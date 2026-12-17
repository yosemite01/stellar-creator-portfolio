/** Test/story-only fixtures for MessagingScreen (issue #1922). */
import type { ChatMessage } from '../hooks/useConversationMessages';

export const MESSAGE_FIXTURES: ChatMessage[] = [
  {
    id: '1',
    text: "Hey! I saw your portfolio and I'm really impressed with your design work.",
    senderId: 'user-2',
    senderName: 'Alice Johnson',
    timestamp: new Date(Date.now() - 3600000),
    status: 'read',
  },
  {
    id: '2',
    text: "Thank you! I appreciate that. What kind of project are you working on?",
    senderId: 'user-1',
    senderName: 'You',
    timestamp: new Date(Date.now() - 3500000),
    status: 'read',
  },
  {
    id: '3',
    text: "We're building a new fintech app and need help with the UI/UX design. Would you be interested in discussing a potential collaboration?",
    senderId: 'user-2',
    senderName: 'Alice Johnson',
    timestamp: new Date(Date.now() - 3400000),
    status: 'read',
  },
  {
    id: '4',
    text: "Absolutely! That sounds exciting. I'd love to learn more about the project scope and timeline.",
    senderId: 'user-1',
    senderName: 'You',
    timestamp: new Date(Date.now() - 3300000),
    status: 'read',
  },
  {
    id: '5',
    text: "Perfect! Let me send you the project brief. We're looking to start in the next 2 weeks.",
    senderId: 'user-2',
    senderName: 'Alice Johnson',
    timestamp: new Date(Date.now() - 300000),
    status: 'delivered',
  },
];
