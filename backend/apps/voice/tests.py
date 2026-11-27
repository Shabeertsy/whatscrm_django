from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import Department, DepartmentRolePermission
from apps.contacts.models import Contact
from apps.core.permissions import Permission
from apps.voice.models import CallHistory

User = get_user_model()


class CallHistoryAPITests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_superuser(
            username="owner",
            email="owner@example.com",
            password="password123",
        )
        self.other_owner = User.objects.create_superuser(
            username="other_owner",
            email="other@example.com",
            password="password123",
        )
        self.dept = Department.objects.create(name="Sales", owner=self.owner)
        DepartmentRolePermission.objects.create(
            department=self.dept,
            role="agent",
            owner=self.owner,
            permissions={Permission.ACCESS_CALL_HISTORY.value: True},
        )
        self.agent = User.objects.create_user(
            username="agent1",
            email="agent1@example.com",
            password="password123",
            first_name="Asha",
            last_name="Rao",
            user_type="agent",
            department=self.dept,
            owner=self.owner,
        )
        self.staff_without_perm = User.objects.create_user(
            username="staff1",
            email="staff1@example.com",
            password="password123",
            user_type="staff",
            department=self.dept,
            owner=self.owner,
        )
        self.contact = Contact.objects.create(
            name="Rahul Sharma",
            phone="+919876543210",
            owner=self.owner,
        )
        self.list_url = reverse("call-history-list-create")

    def test_mobile_post_single_call_with_remark_and_auto_contact_match(self):
        self.client.force_authenticate(user=self.agent)
        payload = {
            "phone_number": "9876543210",
            "call_type": "Incoming",
            "duration": 134,
            "remark": "Requested Goa package quote",
            "external_id": "mob-call-001",
        }
        res = self.client.post(self.list_url, payload, format="json")
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data["call_type"], "incoming")
        self.assertEqual(res.data["duration"], 134)
        self.assertEqual(res.data["duration_formatted"], "2m 14s")
        self.assertEqual(res.data["remark"], "Requested Goa package quote")
        self.assertEqual(str(res.data["contact"]), str(self.contact.id))
        self.assertEqual(res.data["contact_name"], "Rahul Sharma")
        self.assertEqual(res.data["agent_name"], "Asha Rao")

    def test_mobile_post_idempotent_external_id(self):
        self.client.force_authenticate(user=self.agent)
        payload = {
            "phone": "+919999888877",
            "name": "Priya Nair",
            "call_type": "outgoing",
            "duration": 45,
            "remarks": "First remark",
            "external_id": "sync-123",
        }
        res1 = self.client.post(self.list_url, payload, format="json")
        self.assertEqual(res1.status_code, status.HTTP_201_CREATED)

        payload["duration"] = 60
        payload["remarks"] = "Updated remark"
        res2 = self.client.post(self.list_url, payload, format="json")
        self.assertEqual(res2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(CallHistory.objects.filter(owner=self.owner, external_id="sync-123").count(), 1)
        self.assertEqual(res2.data["duration"], 60)
        self.assertEqual(res2.data["remark"], "Updated remark")

    def test_mobile_post_bulk_list(self):
        self.client.force_authenticate(user=self.staff_without_perm)
        payload = [
            {
                "phone_number": "+911111111111",
                "contact_name": "Lead A",
                "call_type": "missed",
                "duration": 0,
                "remark": "Call back later",
            },
            {
                "phone_number": "+912222222222",
                "contact_name": "Lead B",
                "call_type": "outbound",
                "duration": 90,
            },
        ]
        res = self.client.post(self.list_url, payload, format="json")
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data["created"], 2)
        self.assertEqual(CallHistory.objects.filter(owner=self.owner).count(), 2)

    def test_crm_list_filtering_stats_and_tenant_scoping(self):
        CallHistory.objects.create(
            owner=self.owner,
            agent=self.agent,
            contact_name="Alice",
            phone_number="+919000000001",
            call_type="incoming",
            duration=120,
            remark="Interested in Munnar",
        )
        CallHistory.objects.create(
            owner=self.owner,
            agent=self.agent,
            contact_name="Bob",
            phone_number="+919000000002",
            call_type="missed",
            duration=0,
            remark="",
        )
        CallHistory.objects.create(
            owner=self.other_owner,
            agent=self.other_owner,
            contact_name="Other Tenant",
            phone_number="+919000000003",
            call_type="outgoing",
            duration=30,
        )

        # Staff without permission cannot list in CRM
        self.client.force_authenticate(user=self.staff_without_perm)
        forbidden = self.client.get(self.list_url)
        self.assertEqual(forbidden.status_code, status.HTTP_403_FORBIDDEN)

        # Agent with permission sees only tenant records
        self.client.force_authenticate(user=self.agent)
        res = self.client.get(self.list_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["count"], 2)
        self.assertEqual(res.data["stats"]["incoming_count"], 1)
        self.assertEqual(res.data["stats"]["missed_count"], 1)
        self.assertEqual(res.data["stats"]["total_duration"], 120)

        # Search by remark
        search_res = self.client.get(self.list_url, {"search": "Munnar"})
        self.assertEqual(search_res.status_code, status.HTTP_200_OK)
        self.assertEqual(search_res.data["count"], 1)
        self.assertEqual(search_res.data["results"][0]["contact_name"], "Alice")

    def test_crm_patch_remark(self):
        record = CallHistory.objects.create(
            owner=self.owner,
            agent=self.agent,
            contact_name="Charlie",
            phone_number="+919000000009",
            call_type="outgoing",
            duration=55,
            remark="",
        )
        detail_url = reverse("call-history-detail", kwargs={"pk": record.pk})
        self.client.force_authenticate(user=self.agent)

        res = self.client.patch(detail_url, {"remark": "Follow up tomorrow 10am"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["remark"], "Follow up tomorrow 10am")
        record.refresh_from_db()
        self.assertEqual(record.remark, "Follow up tomorrow 10am")
