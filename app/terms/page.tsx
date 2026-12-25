import type { Metadata } from 'next';
import { LegalDocument, type LegalSection } from '@/components/legal/legal-document';

export const metadata: Metadata = {
  title: 'Terms of Service (draft)',
  description: 'Draft terms of service template, pending legal review.',
  robots: { index: false, follow: true },
};

// DRAFT TEMPLATE: generic wording only, no facts about the operator are
// asserted. Must be reviewed and completed by legal counsel before launch.
const sections: LegalSection[] = [
  {
    id: 'acceptance',
    heading: 'Acceptance of these terms',
    body: (
      <p>
        By accessing or using the platform you agree to these terms. If you do not agree, do not use
        the platform. [Operator name, contact details and governing law to be completed during legal
        review.]
      </p>
    ),
  },
  {
    id: 'accounts',
    heading: 'Accounts',
    body: (
      <p>
        You are responsible for the information you provide, for keeping your sign-in credentials
        secure and for activity under your account. You must meet any minimum age requirement that
        applies where you live. [Eligibility requirements to be confirmed during legal review.]
      </p>
    ),
  },
  {
    id: 'content',
    heading: 'Your content',
    body: (
      <p>
        You keep ownership of the portfolio work and other content you post. You grant the platform
        the permission needed to host, display and distribute that content in order to operate the
        service. You must have the rights to anything you upload. [Licence scope to be confirmed
        during legal review.]
      </p>
    ),
  },
  {
    id: 'acceptable-use',
    heading: 'Acceptable use',
    body: (
      <>
        <p>You agree not to:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>post unlawful, infringing, deceptive or harmful content;</li>
          <li>impersonate others or misrepresent your skills or work;</li>
          <li>interfere with, probe or overload the platform or other users&apos; accounts;</li>
          <li>use the platform to send spam or run automated scraping without permission.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'bounties-payments',
    heading: 'Bounties, escrow and payments',
    body: (
      <p>
        Bounties and payments are agreements between the users involved. Payments may settle on a
        public blockchain, can be irreversible and depend on third-party wallets and networks that
        the platform does not control. You are responsible for verifying addresses, amounts and any
        taxes that apply to you. [Fees, dispute handling and refund rules to be completed during
        legal review.]
      </p>
    ),
  },
  {
    id: 'disclaimers',
    heading: 'Disclaimers and limitation of liability',
    body: (
      <p>
        The platform is provided &quot;as is&quot; without warranties of any kind, to the extent
        permitted by law. [Limitation of liability wording to be drafted during legal review.]
      </p>
    ),
  },
  {
    id: 'termination',
    heading: 'Suspension and termination',
    body: (
      <p>
        Accounts that breach these terms may be suspended or closed. You may stop using the platform
        and close your account at any time.
      </p>
    ),
  },
  {
    id: 'changes',
    heading: 'Changes to these terms',
    body: (
      <p>
        These terms may be updated from time to time. Material changes will be communicated through
        the platform. [Effective date to be added once the reviewed version is published.]
      </p>
    ),
  },
];

export default function TermsPage() {
  return <LegalDocument title="Terms of Service" sections={sections} />;
}
