-- Admin WebAuthn credentials for step-up authentication (#1904)
CREATE TABLE "AdminWebAuthnCredential" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "publicKey" TEXT NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "AdminWebAuthnCredential_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdminWebAuthnCredential_credentialId_key" ON "AdminWebAuthnCredential"("credentialId");
CREATE INDEX "AdminWebAuthnCredential_userId_idx" ON "AdminWebAuthnCredential"("userId");

ALTER TABLE "AdminWebAuthnCredential" ADD CONSTRAINT "AdminWebAuthnCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
