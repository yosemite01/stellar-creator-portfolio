import { prisma } from '@/lib/prisma';
import type { CredentialStore } from './step-up';

/** Prisma-backed store of admin WebAuthn credentials (#1904). */
export const prismaCredentialStore: CredentialStore = {
  async listForUser(userId) {
    const rows = await prisma.adminWebAuthnCredential.findMany({
      where: { userId },
      select: { credentialId: true, publicKey: true, counter: true },
    });
    return rows;
  },
  async updateCounter(credentialId, counter) {
    await prisma.adminWebAuthnCredential.update({
      where: { credentialId },
      data: { counter, lastUsedAt: new Date() },
    });
  },
};
