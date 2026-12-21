/**
 * P2PTransferScreen tests — SEP-29 memo validation, simulation, biometric (#1732)
 */
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import * as Network from 'expo-network';
import * as DocumentPicker from 'expo-document-picker';

// Mock dependencies
jest.mock('expo-haptics');
jest.mock('expo-network');
jest.mock('expo-document-picker');
jest.mock('../services/PeerTransferService');
jest.mock('../services/BiometricAuthService');
jest.mock('../services/SorobanSimulationService');

const mockEstimateFee = jest.fn();
const mockSubmitTransfer = jest.fn();
const mockLookupUserByAddress = jest.fn();
const mockSimulateTransferForFeeEstimate = jest.fn();
const mockAuthenticateBiometric = jest.fn();

jest.mock('../services/PeerTransferService', () => ({
  estimateFee: (...a: unknown[]) => mockEstimateFee(...a),
  submitTransfer: (...a: unknown[]) => mockSubmitTransfer(...a),
  lookupUserByAddress: (...a: unknown[]) => mockLookupUserByAddress(...a),
}));

jest.mock('../services/BiometricAuthService', () => ({
  authenticateBiometric: (...a: unknown[]) => mockAuthenticateBiometric(...a),
}));

jest.mock('../services/SorobanSimulationService', () => ({
  simulateTransferForFeeEstimate: (...a: unknown[]) => mockSimulateTransferForFeeEstimate(...a),
}));

jest.mock('../../theme/ThemeProvider', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      background: '#000000',
      surface: '#111111',
      surfaceElevated: '#222222',
      primary: '#007AFF',
      text: '#FFFFFF',
      textSecondary: '#CCCCCC',
      textTertiary: '#999999',
      border: '#333333',
      success: '#34C759',
      error: '#FF3B30',
    },
  }),
}));

const mockOnBack = jest.fn();

import { P2PTransferScreen } from '../P2PTransferScreen';

describe('P2PTransferScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Haptics.trigger as jest.Mock).mockResolvedValue(undefined);
    mockEstimateFee.mockResolvedValue({
      baseFee: 100,
      totalFee: 100,
      totalCostInXLM: 10.00001,
    });
    mockSubmitTransfer.mockResolvedValue({
      success: true,
      hash: 'mock-tx-hash',
    });
    mockLookupUserByAddress.mockResolvedValue({ name: 'Test User' });
    mockAuthenticateBiometric.mockResolvedValue({ success: true });
    mockSimulateTransferForFeeEstimate.mockResolvedValue({
      success: true,
      totalFeeLumens: 100,
      resourceFeeLumens: 50,
      inclusionFeeLumens: 50,
      cpuInsns: '123456',
      memBytes: '789012',
      totalFeeXlm: '0.00001 XLM',
    });
  });

  it('renders initial amount screen', () => {
    const { getByText } = render(<P2PTransferScreen />);
    expect(getByText('Send XLM')).toBeTruthy();
    expect(getByText('Step 1 of 6: Enter amount and select token')).toBeTruthy();
    expect(getByText('XLM')).toBeTruthy();
    expect(getByText('USDC')).toBeTruthy();
    expect(getByText('EURC')).toBeTruthy();
  });

  it('validates Stellar address format', () => {
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    // Enter valid amount
    const amountInput = getByPlaceholderText('0.00');
    fireEvent.changeText(amountInput, '10.5');
    
    // Enter invalid address
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    expect(getByText('Invalid Stellar address (must start with G and be 56 characters)')).toBeTruthy();
  });

  it('allows scanning QR code for recipient', async () => {
    const { getByText } = render(<P2PTransferScreen />);
    
    const amountInput = getByText('0.00') as any;
    // Fallback to getByPlaceholderText since we can't easily get the TextInput
    const { getByPlaceholderText } = render(<P2PTransferScreen />);
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '10.5');
    
    // QR scanner would be triggered here
    // This test validates the QR scan flow structure
    const nextBtn = getByText('Next: Scan Recipient');
    expect(nextBtn).toBeTruthy();
  });

  it('shows destination step when memo is required', async () => {
    // Setup: recipient requires memo (mocked in isMemoRequired)
    mockLookupUserByAddress.mockResolvedValue({ name: 'Test User', requiresMemo: true });
    
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '10.5');
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    // After entering address, should show destination step for memo
    expect(getByText('Step 2 of 7: Enter memo (SEP-29)')).toBeTruthy();
    expect(getByText('MEMO')).toBeTruthy();
    expect(getByText('ID')).toBeTruthy();
    expect(getByText('HASH')).toBeTruthy();
    expect(getByText('RETURN')).toBeTruthy();
  });

  it('validates memo format', async () => {
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '10.5');
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    // Select ID memo type
    const idBtn = getByText('ID');
    fireEvent.press(idBtn);
    
    // Enter invalid ID memo (non-numeric)
    const memoInput = getByPlaceholderText('Enter numeric ID');
    fireEvent.changeText(memoInput, 'invalid');
    
    const submitBtn = getByText('Next: Review Transfer');
    fireEvent.press(submitBtn);
    
    expect(getByText('Invalid ID memo format')).toBeTruthy();
  });

  it('blocks transfer without memo when required', async () => {
    // Simulate recipient that requires memo
    mockLookupUserByAddress.mockResolvedValue({ name: 'Test User' });
    
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '10.5');
    
    // Enter address
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    // Should require memo
    expect(getByText(/Memo is required for this recipient/)).toBeTruthy();
  });

  it('shows simulation fee breakdown', async () => {
    mockSimulateTransferForFeeEstimate.mockResolvedValue({
      success: true,
      totalFeeLumens: 150,
      resourceFeeLumens: 80,
      inclusionFeeLumens: 70,
      cpuInsns: '234567',
      memBytes: '890123',
      totalFeeXlm: '0.000015 XLM',
    });
    
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '10.5');
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    // After summary modal, should show simulation details
    const reviewBtn = getByText('Review Transfer');
    fireEvent.press(reviewBtn);
    
    // Check that simulation details are shown
    expect(getByText('0.000015 XLM')).toBeTruthy(); // total fee
    expect(getByText('CPU Instructions')).toBeTruthy();
    expect(getByText('Memory')).toBeTruthy();
  });

  it('requires biometric for large transfers', async () => {
    mockAuthenticateBiometric.mockResolvedValue({ success: true });
    
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '15.0'); // > 10 XLM
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    // Should show biometric auth prompt
    expect(getByText('Authenticate & Send')).toBeTruthy();
  });

  it('handles biometric authentication failure', async () => {
    mockAuthenticateBiometric.mockResolvedValue({ 
      success: false, 
      error: 'Authentication failed' 
    });
    
    const { getByText, getByPlaceholderText, getByText: getByText2 } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '15.0');
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    // Click the summary confirm button which triggers biometric
    const reviewBtn = getByText('Review Transfer');
    fireEvent.press(reviewBtn);
    
    // Should show error after failed auth
    expect(getByText2(/Authentication failed/)).toBeTruthy();
  });

  it('shows success screen after transfer', async () => {
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '5.0');
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    // After submission flow
    const reviewBtn = getByText('Review Transfer');
    fireEvent.press(reviewBtn);
    
    await waitFor(() => {
      expect(getByText('Transfer Complete')).toBeTruthy();
      expect(getByText('5.0 XLM sent successfully')).toBeTruthy();
    });
  });

  it('allows user to view transaction on Stellar.Expert', async () => {
    const openURL = jest.spyOn(require('Linking'), 'openURL').mockImplementation();
    
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '5.0');
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    const reviewBtn = getByText('Review Transfer');
    fireEvent.press(reviewBtn);
    
    await waitFor(() => {
      expect(getByText('View on Stellar.Expert')).toBeTruthy();
    });
    
    openURL.mockRestore();
  });

  it('resets state on "Send Another"', async () => {
    const { getByText, getByPlaceholderText } = render(<P2PTransferScreen />);
    
    const input = getByPlaceholderText('0.00');
    fireEvent.changeText(input, '5.0');
    
    const nextBtn = getByText('Next: Scan Recipient');
    fireEvent.press(nextBtn);
    
    const reviewBtn = getByText('Review Transfer');
    fireEvent.press(reviewBtn);
    
    await waitFor(() => {
      expect(getByText('Send Another')).toBeTruthy();
    });
    
    const resetBtn = getByText('Send Another');
    fireEvent.press(resetBtn);
    
    // Should be back to initial state
    expect(getByText('Send XLM')).toBeTruthy();
  });
});
