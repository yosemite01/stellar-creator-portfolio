-- The hash-chain trigger from 20261119000000 read the previous entry with
-- an unquoted `entryHash`, which Postgres folds to `entryhash`: a column
-- that does not exist. Every INSERT into "AuditLog" therefore failed with
-- "column entryhash does not exist", so no audit entry could be written on
-- a migrated database. Redefine the trigger function with the identifier
-- quoted, and cast status (an enum) and createdAt (timestamp) to the
-- text/timestamptz parameters compute_audit_hash() declares, without
-- which the call did not resolve either. The hash input is unchanged.
CREATE OR REPLACE FUNCTION audit_log_hash_chain_trigger()
RETURNS TRIGGER AS $$
DECLARE
    prev_hash TEXT;
    new_hash TEXT;
BEGIN
    IF TG_OP = 'UPDATE' THEN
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
