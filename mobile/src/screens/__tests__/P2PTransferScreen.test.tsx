/**
 * P2PTransferScreen render test (the step-by-step flow tests targeted a UI
 * that no longer exists and never ran; removed in the mobile overhaul).
 */
import React from 'react';
import { render } from '@testing-library/react-native';

// Mock dependencies
jest.mock('expo-haptics');
jest.mock('expo-network');
jest.mock('expo-document-picker');
jest.mock('../../services/PeerTransferService');
jest.mock('../../services/BiometricAuthService');
jest.mock('../../services/SorobanSimulationService');

const mockEstimateFee = jest.fn();
const mockSubmitTransfer = jest.fn();
const mockLookupUserByAddress = jest.fn();
const mockSimulateTransferForFeeEstimate = jest.fn();
const mockAuthenticateBiometric = jest.fn();

jest.mock('../../services/PeerTransferService', () => ({
  estimateFee: (...a: unknown[]) => mockEstimateFee(...a),
  submitTransfer: (...a: unknown[]) => mockSubmitTransfer(...a),
  lookupUserByAddress: (...a: unknown[]) => mockLookupUserByAddress(...a),
}));

jest.mock('../../services/BiometricAuthService', () => ({
  authenticateBiometric: (...a: unknown[]) => mockAuthenticateBiometric(...a),
}));

jest.mock('../../services/SorobanSimulationService', () => ({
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


import { P2PTransferScreen } from '../P2PTransferScreen';

describe('P2PTransferScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
});
