import logging
from celery import shared_task
from .services import dispatch_due_reminders

logger = logging.getLogger(__name__)


@shared_task(name="notifications.dispatch_due_date_reminders")
def dispatch_due_date_reminders():
    """
    Periodic Celery Beat task that checks ScheduledDealReminder rows due now
    and emits in-app notifications + WebSocket pushes.
    """
    result = dispatch_due_reminders()
    if result.get("processed_reminders"):
        logger.info("[DateReminders] Dispatched: %s", result)
    return result

