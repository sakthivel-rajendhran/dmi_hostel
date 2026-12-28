-- Remove Gate Guard Portal accounts, sessions, exclusive tables, and enum value
DELETE FROM user_sessions WHERE user_id IN ('GATE-GUARD-001', 'GATE-GUARD-002');
DELETE FROM users WHERE role = 'gate_guard' AND id IN ('GATE-GUARD-001', 'GATE-GUARD-002');
DROP TABLE IF EXISTS gate_guard_pins;
DROP TABLE IF EXISTS gate_guard_shifts;
ALTER TABLE users MODIFY COLUMN role ENUM('student','warden','staff','hod','principal','correspondent','security','admin') NOT NULL;
