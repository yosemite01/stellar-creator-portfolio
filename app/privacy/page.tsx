import type { Metadata } from 'next';
import { LegalDocument, type LegalSection } from '@/components/legal/legal-document';

export const metadata: Metadata = {
  title: 'Privacy Policy (draft)',
  description: 'Draft privacy policy template, pending legal review.',
  robots: { index: false, follow: true },
};

// DRAFT TEMPLATE: generic wording only, no facts about the operator are
// asserted. Must be reviewed and completed by legal counsel before launch.
const sections: LegalSection[] = [
  {
    id: 'scope',
    heading: 'Scope',
    body: (
      <p>
        This policy is intended to explain what information the platform collects when you browse
        it, create an account, publish a portfolio, take part in bounties or connect a wallet, and
        how that information is used. [Operator name, contact details and governing jurisdiction
        to be completed during legal review.]
      </p>
    ),
  },
  {
    id: 'information-we-collect',
    heading: 'Information we collect',
    body: (
      <>
        <p>Depending on how you use the platform, this may include:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>account details you provide, such as a name, email address and profile content;</li>
          <li>portfolio material, messages, reviews and other content you upload or post;</li>
          <li>public wallet addresses and on-chain transaction references you choose to link;</li>
          <li>technical data such as device, browser, log and approximate usage information.</li>
        </ul>
        <p>
          Blockchain transactions are public by design and cannot be altered or deleted by the
          platform.
        </p>
      </>
    ),
  },
  {
    id: 'how-we-use-information',
    heading: 'How information is used',
    body: (
      <p>
        Information is used to operate and secure the service, to show your public profile and work,
        to facilitate bounties and payments you initiate, to communicate with you about your account,
        and to understand and improve how the platform is used. [Legal bases for processing to be
        confirmed during legal review.]
      </p>
    ),
  },
  {
    id: 'sharing',
    heading: 'Sharing',
    body: (
      <p>
        Content you make public is visible to other users and visitors. Information may also be
        shared with service providers that host or operate parts of the platform, or where required
        by law. [List of processors and transfer safeguards to be completed during legal review.]
      </p>
    ),
  },
  {
    id: 'cookies',
    heading: 'Cookies and analytics',
    body: (
      <p>
        The platform uses cookies or similar storage that are needed for sign-in and core features,
        and may use privacy-conscious analytics to measure performance. [Cookie categories and
        consent mechanism to be confirmed during legal review.]
      </p>
    ),
  },
  {
    id: 'retention',
    heading: 'Retention and security',
    body: (
      <p>
        Information is kept for as long as needed to provide the service and meet legal
        obligations, and is protected with reasonable technical and organisational measures. No
        method of transmission or storage is completely secure. [Retention periods to be completed
        during legal review.]
      </p>
    ),
  },
  {
    id: 'your-rights',
    heading: 'Your choices and rights',
    body: (
      <p>
        You can update or delete much of your profile content from your account settings. Depending
        on where you live, you may have rights to access, correct, delete or export your personal
        data, or to object to certain processing. [Contact method for requests to be completed
        during legal review.]
      </p>
    ),
  },
  {
    id: 'changes',
    heading: 'Changes to this policy',
    body: (
      <p>
        This policy may be updated from time to time. Material changes will be communicated through
        the platform. [Effective date to be added once the reviewed version is published.]
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return <LegalDocument title="Privacy Policy" sections={sections} />;
}
