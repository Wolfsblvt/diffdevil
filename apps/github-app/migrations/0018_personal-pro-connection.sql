-- SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
-- A confirmation names the organisation and exact connection it covered. Legacy
-- writers can change the connection without touching either confirmation column.
ALTER TABLE free_connections ADD COLUMN pro_confirmed_organisation_id INTEGER;
ALTER TABLE free_connections ADD COLUMN pro_confirmed_since TEXT;
