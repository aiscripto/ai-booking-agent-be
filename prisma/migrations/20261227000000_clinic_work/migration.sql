ALTER TABLE "appointments" ADD COLUMN "completed_at" TIMESTAMP(3),
  ADD COLUMN "follow_up_title" TEXT, ADD COLUMN "follow_up_due" DATE,
  ADD COLUMN "follow_up_done_at" TIMESTAMP(3);
CREATE INDEX "appointments_tenant_id_appointment_date_time_idx" ON "appointments"("tenant_id", "appointment_date_time");
CREATE UNIQUE INDEX "appointments_occupied_slot_key" ON "appointments"("tenant_id", "calendar_id", "appointment_date_time") WHERE "status" <> 'CANCELLED';
DROP INDEX "appointments_tenant_id_calendar_id_appointment_date_time_key";

-- Upgrade stock clinic roles. Preserve custom permission sets.
UPDATE roles SET permissions = ARRAY['dashboard.view','appointments.view','appointments.cancel','appointments.own_only','clinic.work']
WHERE is_system AND tenant_id IN (SELECT id FROM tenants WHERE industry = 'HEALTHCARE')
AND ((code = 'CONSULTANT' AND permissions <@ ARRAY['dashboard.view','appointments.view','appointments.cancel','appointments.own_only'] AND cardinality(permissions) = 4)
OR (code = 'PROVIDER' AND permissions <@ ARRAY['dashboard.view','appointments.view','appointments.create','appointments.cancel','calls.view','calls.transcripts'] AND cardinality(permissions) = 6));
