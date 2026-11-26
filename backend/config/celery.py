import os
from celery import Celery
from celery.schedules import crontab

# Set the default Django settings module for the 'celery' program.
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

app = Celery('config')

# Using a string here means the worker doesn't have to serialize
# the configuration object to child processes.
# - namespace='CELERY' means all celery-related configuration keys
#   should have a `CELERY_` prefix.
app.config_from_object('django.conf:settings', namespace='CELERY')


# Celery Beat — Periodic Tasks
app.conf.beat_schedule = {
    # Scan for due campaigns every 5 minutes and dispatch Celery runs.
    "dispatch-due-campaigns": {
        "task": "campaigns.dispatch_due_campaigns",
        "schedule": crontab(minute="*/5"),
    },
    # Scan due custom-field date reminders every 5 minutes and push notifications.
    "dispatch-due-date-reminders": {
        "task": "notifications.dispatch_due_date_reminders",
        "schedule": crontab(minute="*/5"),
    },
}

# Load task modules from all registered Django apps.
app.autodiscover_tasks()

@app.task(bind=True, ignore_result=True)
def debug_task(self):
    print(f'Request: {self.request!r}')
