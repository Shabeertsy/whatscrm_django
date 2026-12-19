"""
Click4Trip AI calling agent (Malayalam / Hindi / English) using Plivo + Sarvam + Pipecat.

Flow:
    CRM triggers call (or trigger_call.py) -> Plivo dials customer
    -> customer picks up -> Plivo fetches Answer XML (/api/voice/ai-calls/plivo-answer/)
    -> Plivo opens bidirectional stream wss://<server>/ws
    -> this agent talks (Sarvam STT -> LLM -> Sarvam TTS)
    -> agent calls save_trip_details() -> POST to CRM
    -> on hangup: recording (WAV) + transcript uploaded to CRM

Run one instance per language:
    AGENT_LANG=ml-IN python agent.py --transport plivo --port 7860
    AGENT_LANG=hi-IN python agent.py --transport plivo --port 7861
    AGENT_LANG=en-IN python agent.py --transport plivo --port 7862
"""

from loguru import logger

from pipecat.adapters.schemas.tools_schema import ToolsSchema
from pipecat.frames.frames import LLMRunFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair
from pipecat.processors.audio.audio_buffer_processor import AudioBufferProcessor
from pipecat.runner.types import RunnerArguments
from pipecat.runner.utils import parse_telephony_websocket
from pipecat.serializers.plivo import PlivoFrameSerializer
from pipecat.services.llm_service import FunctionCallParams
from pipecat.services.sarvam.llm import SarvamLLMService
from pipecat.services.sarvam.stt import SarvamSTTService
from pipecat.services.sarvam.tts import SarvamTTSService
from pipecat.transports.websocket.fastapi import (
    FastAPIWebsocketParams,
    FastAPIWebsocketTransport,
)
from pipecat.workers.runner import WorkerRunner

from config import (
    AGENT_LANG,
    PLIVO_AUTH_ID,
    PLIVO_AUTH_TOKEN,
    SARVAM_API_KEY,
    SAVE_TRIP_SCHEMA,
    VOICES,
    system_prompt,
)
from crm_client import save_trip_details_to_crm, upload_recording_to_crm


async def bot(runner_args: RunnerArguments):
    # Read Plivo's WebSocket start event so we get stream_id and call_id (CallUUID).
    _, call_data = await parse_telephony_websocket(runner_args.websocket)
    call_sid = call_data["call_id"]
    stream_id = call_data["stream_id"]
    logger.info(f"Plivo call connected: call_id={call_sid} stream_id={stream_id}")

    serializer = PlivoFrameSerializer(
        stream_id=stream_id,
        call_id=call_sid,
        auth_id=PLIVO_AUTH_ID or None,
        auth_token=PLIVO_AUTH_TOKEN or None,
    )
    transport = FastAPIWebsocketTransport(
        websocket=runner_args.websocket,
        params=FastAPIWebsocketParams(
            audio_in_enabled=True,
            audio_out_enabled=True,
            add_wav_header=False,
            serializer=serializer,
        ),
    )

    stt = SarvamSTTService(
        api_key=SARVAM_API_KEY,
        settings=SarvamSTTService.Settings(
            model="saaras:v4", language=AGENT_LANG, vad_signals=True
        ),
    )
    tts = SarvamTTSService(
        api_key=SARVAM_API_KEY,
        settings=SarvamTTSService.Settings(
            model="bulbul:v4-flash", voice=VOICES[AGENT_LANG], language=AGENT_LANG
        ),
        sample_rate=8000,
    )
    llm = SarvamLLMService(
        api_key=SARVAM_API_KEY,
        settings=SarvamLLMService.Settings(model="sarvam-105b"),
    )

    trip_saved = {"done": False}

    async def save_trip_details(params: FunctionCallParams):
        saved = await save_trip_details_to_crm(
            call_sid=call_sid,
            language=AGENT_LANG,
            arguments=dict(params.arguments),
        )
        if saved:
            trip_saved["done"] = True
        await params.result_callback({"saved": saved})

    llm.register_function("save_trip_details", save_trip_details)

    messages = [{"role": "system", "content": system_prompt(AGENT_LANG)}]
    context = LLMContext(messages, tools=ToolsSchema(standard_tools=[SAVE_TRIP_SCHEMA]))
    agg = LLMContextAggregatorPair(context)

    # Records both customer and AI audio at 8kHz mono for CRM upload.
    audiobuffer = AudioBufferProcessor(num_channels=1)

    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            agg.user(),
            llm,
            tts,
            transport.output(),
            audiobuffer,
            agg.assistant(),
        ]
    )

    worker = PipelineWorker(
        pipeline,
        params=PipelineParams(audio_in_sample_rate=8000, audio_out_sample_rate=8000),
    )
    runner = WorkerRunner(handle_sigint=runner_args.handle_sigint)
    await runner.add_workers(worker)

    @audiobuffer.event_handler("on_audio_data")
    async def on_audio_data(buffer, audio, sample_rate, num_channels):
        transcript = [
            {"role": m["role"], "text": m.get("content")}
            for m in context.get_messages()
            if m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)
        ]
        await upload_recording_to_crm(
            call_sid=call_sid,
            language=AGENT_LANG,
            trip_saved=trip_saved["done"],
            transcript=transcript,
            audio=audio,
            sample_rate=sample_rate,
            num_channels=num_channels,
        )

    @transport.event_handler("on_client_connected")
    async def on_connected(transport, client):
        await audiobuffer.start_recording()
        messages.append(
            {
                "role": "system",
                "content": (
                    "Greet the customer, say you're calling from Click4Trip about "
                    "their trip enquiry, and ask if now is a good time."
                ),
            }
        )
        await worker.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def on_disconnected(transport, client):
        logger.info(f"Plivo call ended: {call_sid}")
        await audiobuffer.stop_recording()
        await runner.cancel()

    await runner.run()


if __name__ == "__main__":
    from pipecat.runner.run import main

    main()

