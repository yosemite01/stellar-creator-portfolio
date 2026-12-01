-- Deleting a user (account deletion, GDPR erasure, admin delete) fires
-- AuditLog's ON DELETE SET NULL foreign key, which is an UPDATE of
-- "userId" -> NULL. The hash-chain trigger rejected every UPDATE, so no
-- user with an audit entry could ever be deleted. Allow exactly that
-- update (only "userId" changes, and only to NULL) and keep rejecting
-- every other modification. entryHash/prevHash are left untouched, so the
-- chain links stay intact; the erased user id is the one field verifiers
-- must treat as redactable.
CREATE OR REPLACE FUNCTION audit_log_hash_chain_trigger()
RETURNS TRIGGER AS $$
DECLARE
    prev_hash TEXT;
    new_hash TEXT;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD."userId" IS NOT NULL
           AND NEW."userId" IS NULL
           AND (to_jsonb(NEW) - 'userId') = (to_jsonb(OLD) - 'userId') THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Audit log entries cannot be modified - hash chain integrity would be broken';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Audit log entries cannot be deleted - hash chain integrity would be broken';
    END IF;

    SELECT "entryHash" INTO prev_hash
    FROM "AuditLog"
    ORDER BY "createdAt" DESC, id DESC
    LIMIT 1;

    new_hash := compute_audit_hash(
        NEW.id,
        NEW."userId",
        NEW.resource,
        NEW.action,
        NEW."resourceId",
        NEW.payload,
        NEW."httpMethod",
        NEW."requestPath",
        NEW.status::text,
        NEW."errorMessage",
        NEW."traceId",
        NEW."ipHash",
        NEW."userAgent",
        NEW."geoCountry",
        NEW."createdAt"::timestamptz,
        COALESCE(prev_hash, '')
    );

    NEW."prevHash" := prev_hash;
    NEW."entryHash" := new_hash;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
