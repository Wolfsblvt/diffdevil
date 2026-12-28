-- SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
-- The same included connection can fall back to Free when the grant ends. Existing
-- Free connections never consented to a retained GitHub authorization.
ALTER TABLE free_connections ADD COLUMN personal_pro INTEGER NOT NULL DEFAULT 0 CHECK (personal_pro IN (0, 1));
