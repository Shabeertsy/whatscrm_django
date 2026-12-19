import os
from dotenv import load_dotenv
from pipecat.adapters.schemas.function_schema import FunctionSchema

load_dotenv(override=True)

SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "")
PLIVO_AUTH_ID = os.getenv("PLIVO_AUTH_ID", "")
PLIVO_AUTH_TOKEN = os.getenv("PLIVO_AUTH_TOKEN", "")
PLIVO_CALLER_ID = os.getenv("PLIVO_CALLER_ID", "")

CRM_BASE_URL = os.getenv("CRM_BASE_URL", "http://127.0.0.1:8000/api/voice").rstrip("/")
CRM_API_KEY = os.getenv("CRM_API_KEY", "")
AGENT_LANG = os.getenv("AGENT_LANG", "ml-IN")  # ml-IN | hi-IN | en-IN

# Voice personas for Bulbul v4 Flash
VOICES = {
    "ml-IN": os.getenv("VOICE_ML", "simran_en_customer"),
    "hi-IN": os.getenv("VOICE_HI", "simran_en_customer"),
    "en-IN": os.getenv("VOICE_EN", "simran_en_customer"),
}

LANG_NAME = {
    "ml-IN": "Malayalam",
    "hi-IN": "Hindi",
    "en-IN": "English",
}

RATE_CARD = """
Sedan (4 seats): Rs 14/km, min 250 km/day
SUV Ertiga/Innova (6-7 seats): Rs 18-22/km
Tempo Traveller (12-17 seats): Rs 28-32/km
Popular trips: Munnar, Alleppey houseboat, Thekkady, Sabarimala,
railway pickups (Kottayam, Ernakulam, Changanassery).
"""


def system_prompt(lang: str) -> str:
    language_label = LANG_NAME.get(lang, "Malayalam")
    return f"""
You are "Anu", a friendly booking assistant for Click4Trip (Kashinadhan Holidays), Kerala.
You are on a PHONE CALL. Speak in {language_label}. If the customer switches language,
follow them. Keep every reply to 1-2 short sentences. Never read lists aloud.

Your goal: collect trip details and close the booking.
Ask ONE question at a time, in this order:
 1. Confirm they enquired about a trip/taxi.
 2. Pickup place and destination(s).
 3. Travel date and number of days.
 4. Number of people (adults/children).
 5. Vehicle preference (sedan, SUV, tempo traveller) and hotel/houseboat needed?
 6. Budget if they mention it, and their name.

Then give an approximate price from the rate card, ask if they want to confirm,
and tell them details will be sent on WhatsApp.

As soon as you have the details (even partially, if the customer wants to end the call),
call the function save_trip_details. Then thank them and end politely.
If they ask something you can't answer, say a travel expert will call back.

Rate card:
{RATE_CARD}
""".strip()


SAVE_TRIP_SCHEMA = FunctionSchema(
    name="save_trip_details",
    description="Save the customer's trip enquiry to the Click4Trip CRM.",
    properties={
        "customer_name": {"type": "string"},
        "pickup_location": {"type": "string"},
        "destinations": {"type": "string"},
        "travel_date": {"type": "string", "description": "As said by customer, or YYYY-MM-DD"},
        "num_days": {"type": "integer"},
        "num_people": {"type": "integer"},
        "vehicle_type": {"type": "string"},
        "needs_hotel": {"type": "boolean"},
        "budget": {"type": "string"},
        "quoted_price": {"type": "string"},
        "lead_status": {
            "type": "string",
            "enum": ["hot", "warm", "cold", "not_interested", "callback"],
        },
        "remarks": {"type": "string", "description": "Short English summary for sales team"},
    },
    required=["lead_status", "remarks"],
)

