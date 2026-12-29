-- SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
-- A retry carries sanitized effect evidence for this delivery. NULL leaves earlier attempts unknown.
ALTER TABLE deliveries ADD COLUMN retry_effects_json TEXT;
