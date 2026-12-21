import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Modal,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import {
  estimateFee,
  submitTransfer,
  lookupUserByAddress,
  XLMTransferParams,
  FeeEstimate,
} from '../services/PeerTransferService';
import { simulateTransferForFeeEstimate } from '../services/SorobanSimulationService';
import { authenticateBiometric } from '../services/BiometricAuthService';
import { FontSize, FontWeight, Radius, Spacing } from '../theme/tokens';
import { trigger as triggerHaptic } from '../haptics/HapticEngine';
import { QRScannerModal } from '../components/QRScannerModal';

type TransferStep = 'amount' | 'qrScan' | 'destination' | 'preview' | 'biometric' | 'submit' | 'success';

interface TransferState {
  step: TransferStep;
  amount: string;
  token: 'XLM' | 'USDC' | 'EURC';
  recipientAddress: string;
  recipientName?: string;
  memo?: string;
  memoType?: 'text' | 'id' | 'hash' | 'return';
  feeEstimate: FeeEstimate | null;
  simulationFee?: {
    totalFeeLumens: number;
    resourceFeeLumens: number;
    inclusionFeeLumens: number;
    cpuInsns: string;
    memBytes: string;
  };
  transactionHash?: string;
  error?: string;
  isLoading: boolean;
  isScanning: boolean;
}

export function P2PTransferScreen() {
  const { colors, isDark } = useTheme();
  const [state, setState] = useState<TransferState>({
    step: 'amount',
    amount: '',
    token: 'XLM',
    recipientAddress: '',
    memo: '',
    memoType: undefined,
    feeEstimate: null,
    isLoading: false,
    isScanning: false,
  });

  const isValidStellarAddress = (address: string): boolean => /^G[A-Z2-7]{55}$/.test(address.trim());

  const handleAmountChange = (text: string) => {
    setState((prev) => ({ ...prev, amount: text }));
  };

  const handleTokenSelect = (token: 'XLM' | 'USDC' | 'EURC') => {
    setState((prev) => ({ ...prev, token }));
  };

  // ── SEP-29 Memo validation helpers ─────────────────────────────────────────────────────────

  const isMemoRequired = (address: string): boolean => {
    // Check if recipient is a托管 account (requires memo)
    // In production, this would call an API to check if the account is a托管
    // For now, we assume all recipients require memos for safety
    return true;
  };

  const validateMemo = (memo: string, memoType: string): boolean => {
    switch (memoType) {
      case 'id':
        // ID memo must be a numeric string up to 64 bits
        return /^\d+$/.test(memo) && parseInt(memo, 10) <= 2**64 - 1;
      case 'text':
        // Text memo must be <= 28 bytes when UTF-8 encoded
        return new TextEncoder().encode(memo).length <= 28;
      case 'hash':
      case 'return':
        // Hash and Return memos must be 64-char hex strings
        return /^[a-fA-F0-9]{64}$/.test(memo);
      default:
        return false;
    }
  };

  const handleQRScan = useCallback(async () => {
    // Open the QR scanner modal — expo-barcode-scanner integration
    setState((prev) => ({ ...prev, error: undefined, isScanning: true }));
  }, []);

  const handleQRScanned = useCallback((address: string) => {
    setState((prev) => ({
      ...prev,
      isScanning: false,
      recipientAddress: address,
      error: undefined,
    }));

    // Check if memo is required and auto-lookup recipient name
    const requiresMemo = isMemoRequired(address);
    
    lookupUserByAddress(address).then((user) => {
      setState((prev) => ({
        ...prev,
        recipientName: user?.name,
        memoType: requiresMemo ? 'text' : undefined,
      }));
    });
  }, []);

  const handleRecipientChange = useCallback(
    async (address: string) => {
      setState((prev) => ({ ...prev, recipientAddress: address, error: undefined }));

      if (!isValidStellarAddress(address)) {
        if (address.length > 10) {
          setState((prev) => ({
            ...prev,
            error: 'Invalid Stellar address (must start with G and be 56 characters)',
          }));
        }
        return;
      }

      // Check if memo is required
      const requiresMemo = isMemoRequired(address);
      
      // Lookup user by address
      const user = await lookupUserByAddress(address);
      setState((prev) => ({
        ...prev,
        recipientName: user?.name,
        memoType: requiresMemo ? 'text' : undefined,
      }));
    },
    [],
  );

  const handlePreview = useCallback(async () => {
    if (!state.amount || parseFloat(state.amount) <= 0) {
      setState((prev) => ({ ...prev, error: 'Please enter a valid amount' }));
      return;
    }

    if (!isValidStellarAddress(state.recipientAddress)) {
      setState((prev) => ({
        ...prev,
        error: 'Please enter a valid recipient address',
      }));
      return;
    }

    // Validate memo if required
    const requiresMemo = isMemoRequired(state.recipientAddress);
    if (requiresMemo && (!state.memo || !state.memoType)) {
      setState((prev) => ({
        ...prev,
        error: 'Memo is required for this recipient (SEP-29)',
      }));
      return;
    }

    if (state.memo && state.memoType && !validateMemo(state.memo, state.memoType)) {
      setState((prev) => ({
        ...prev,
        error: `Invalid ${state.memoType} memo format`,
      }));
      return;
    }

    setState((prev) => ({ ...prev, isLoading: true }));

    try {
      // Simulate transaction before fee estimation
      const simulation = await simulateTransferForFeeEstimate({
        contractId: 'CZD77WQG3H7X2D23V3G3Q5Q5Q5Q5Q5Q5Q5Q5Q5Q5Q5Q5Q5Q5Q5Q5',
        method: 'payment',
        args: [
          state.recipientAddress,
          parseFloat(state.amount) * 10_000_000, // Convert to stroops
        ],
        sourceAccount: 'GBRPYHIL2CI3WHZKZMFNC7ARYKPYGTNUQSUW35DTLM3NNLRCXHZ45V2M',
      });

      if (!simulation.success) {
        setState((prev) => ({
          ...prev,
          error: simulation.error,
          isLoading: false,
          isScanning: false,
        }));
        return;
      }

      const params: XLMTransferParams = {
        amount: parseFloat(state.amount),
        recipientAddress: state.recipientAddress,
        token: state.token,
      };

      const feeEstimate = await estimateFee(params);
      setState((prev) => ({
        ...prev,
        feeEstimate,
        simulationFee: {
          totalFeeLumens: simulation.totalFeeLumens,
          resourceFeeLumens: simulation.resourceFeeLumens,
          inclusionFeeLumens: simulation.inclusionFeeLumens,
          cpuInsns: simulation.cpuInsns,
          memBytes: simulation.memBytes,
        },
        step: 'preview',
        isLoading: false,
        isScanning: false,
      }));
    } catch (error) {
      setState((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : 'Failed to estimate fee',
        isLoading: false,
        isScanning: false,
      }));
    }
  }, [state.amount, state.recipientAddress, state.token, state.memo, state.memoType]);

  const handleBiometricAuth = useCallback(async () => {
    const amount = parseFloat(state.amount);
    const requiresBiometric = amount > 10; // > 10 XLM

    if (!requiresBiometric) {
      setState((prev) => ({ ...prev, step: 'submit' }));
      return;
    }

    try {
      const result = await authenticateBiometric();
      if (result.success) {
        setState((prev) => ({ ...prev, step: 'submit' }));
        await triggerHaptic('success');
      } else {
        setState((prev) => ({
          ...prev,
          error: result.error || 'Biometric authentication failed',
        }));
      }
    } catch (error) {
      setState((prev) => ({
        ...prev,
        error: 'Authentication failed',
      }));
    }
  }, [state.amount]);

  const handleSubmit = useCallback(async () => {
    setState((prev) => ({ ...prev, isLoading: true }));

    try {
      // Mock keypair for demonstration
      const sourceKeypair = {
        publicKey: 'GBRPYHIL2CI3WHZKZMFNC7ARYKPYGTNUQSUW35DTLM3NNLRCXHZ45V2M',
        secretKey: 'mock-secret-key',
      };

      const params: XLMTransferParams = {
        amount: parseFloat(state.amount),
        recipientAddress: state.recipientAddress,
        token: state.token,
      };

      const result = await submitTransfer(params, sourceKeypair);

      if (result.success && result.hash) {
        setState((prev) => ({
          ...prev,
          step: 'success',
          transactionHash: result.hash,
          isLoading: false,
  isScanning: false,
        }));
        await triggerHaptic('success');
      } else {
        setState((prev) => ({
          ...prev,
          error: result.error || 'Transfer failed',
          isLoading: false,
  isScanning: false,
        }));
      }
    } catch (error) {
      setState((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : 'Transfer failed',
        isLoading: false,
  isScanning: false,
      }));
    }
  }, [state.amount, state.recipientAddress, state.token]);

  const handleViewTx = useCallback(() => {
    if (state.transactionHash) {
      const network = 'public'; // or 'testnet'
      Linking.openURL(
        `https://stellar.expert/explorer/${network}/tx/${state.transactionHash}`,
      );
    }
  }, [state.transactionHash]);

  const handleReset = () => {
    setState({
      step: 'amount',
      amount: '',
      token: 'XLM',
      recipientAddress: '',
      memo: '',
      memoType: undefined,
      feeEstimate: null,
      simulationFee: undefined,
      isLoading: false,
      isScanning: false,
    });
  };

  // ── Destination step (for memo input) ───────────────────────────────────────────────────────

  const handleDestinationPreview = useCallback(() => {
    if (!state.recipientAddress) {
      setState((prev) => ({ ...prev, error: 'Please enter recipient address first' }));
      return;
    }

    const requiresMemo = isMemoRequired(state.recipientAddress);
    if (requiresMemo) {
      setState((prev) => ({ ...prev, step: 'destination' }));
    } else {
      setState((prev) => ({ ...prev, step: 'preview' }));
    }
  }, [state.recipientAddress]);

  const handleMemoChange = useCallback((text: string) => {
    setState((prev) => ({ ...prev, memo: text, error: undefined }));
  }, []);

  const handleMemoTypeSelect = useCallback((type: 'text' | 'id' | 'hash' | 'return') => {
    setState((prev) => ({ ...prev, memoType: type, error: undefined }));
  }, []);

  const handleMemoSubmit = useCallback(() => {
    if (!state.memo || !state.memoType) {
      setState((prev) => ({ ...prev, error: 'Please enter a valid memo' }));
      return;
    }

    if (!validateMemo(state.memo, state.memoType)) {
      setState((prev) => ({
        ...prev,
        error: `Invalid ${state.memoType} memo format`,
      }));
      return;
    }

    setState((prev) => ({ ...prev, step: 'preview' }));
  }, [state.memo, state.memoType]);

  // ── Summary sheet modal ─────────────────────────────────────────────────────────────────────

  const [showSummarySheet, setShowSummarySheet] = useState(false);

  const showSummaryModal = useCallback(() => {
    setShowSummarySheet(true);
  }, []);

  const hideSummaryModal = useCallback(() => {
    setShowSummarySheet(false);
  }, []);

  // ── Main render ─────────────────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* Summary Sheet Modal */}
      <Modal
        visible={showSummarySheet}
        transparent
        animationType="slide"
        onRequestClose={hideSummaryModal}
      >
        <Pressable
          style={[styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
          onPress={hideSummaryModal}
        >
          <View style={[styles.summarySheet, { backgroundColor: colors.surface }]}>
            <View style={styles.summaryHeader}>
              <View style={styles.summaryTitleRow}>
                <Text style={[styles.summaryTitle, { color: colors.text }]}>Transfer Details</Text>
                <Pressable onPress={hideSummaryModal}>
                  <Text style={[styles.summaryClose, { color: colors.textSecondary }]}>✕</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.summaryContent}>
              {/* Amount */}
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Amount</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {state.amount} {state.token}
                </Text>
              </View>

              {/* Recipient */}
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Recipient</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {state.recipientName || state.recipientAddress}
                </Text>
              </View>

              {/* Memo (if present) */}
              {state.memo && (
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>
                    Memo ({state.memoType?.toUpperCase()})
                  </Text>
                  <Text style={[styles.summaryValue, { color: colors.text }]}>
                    {state.memo}
                  </Text>
                </View>
              )}

              {/* Fee breakdown */}
              <View style={[styles.summaryRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Network Fee</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {state.simulationFee 
                    ? `${(state.simulationFee.totalFeeLumens / 10_000_000).toFixed(7)} XLM`
                    : 'N/A'}
                </Text>
              </View>

              {/* Resource Fee */}
              {state.simulationFee && (
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Resource Fee</Text>
                  <Text style={[styles.summaryValue, { color: colors.text }]}>
                    {(state.simulationFee.resourceFeeLumens / 10_000_000).toFixed(7)} XLM
                  </Text>
                </View>
              )}

              {/* Inclusion Fee */}
              {state.simulationFee && (
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Inclusion Fee</Text>
                  <Text style={[styles.summaryValue, { color: colors.text }]}>
                    {(state.simulationFee.inclusionFeeLumens / 10_000_000).toFixed(7)} XLM
                  </Text>
                </View>
              )}

              {/* CPU Instructions */}
              {state.simulationFee && (
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>CPU Instructions</Text>
                  <Text style={[styles.summaryValue, { color: colors.text }]}>
                    {state.simulationFee.cpuInsns}
                  </Text>
                </View>
              )}

              {/* Memory Bytes */}
              {state.simulationFee && (
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Memory</Text>
                  <Text style={[styles.summaryValue, { color: colors.text }]}>
                    {state.simulationFee.memBytes}
                  </Text>
                </View>
              )}

              {/* Total Cost */}
              <View style={[styles.summaryRow, { borderTopWidth: 2, borderTopColor: colors.border, paddingTop: Spacing.lg }]}>
                <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Total Cost</Text>
                <Text style={[styles.summaryValue, { color: colors.primary, fontWeight: FontWeight.bold }]}>
                  {(parseFloat(state.amount) + (state.simulationFee?.totalFeeLumens || 0) / 10_000_000).toFixed(7)} {state.token}
                </Text>
              </View>
            </View>

            <View style={styles.summaryFooter}>
              <Pressable
                onPress={hideSummaryModal}
                style={styles.summaryButton}
              >
                <Text style={[styles.summaryButtonText, { color: colors.primary }]}>Review Details</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  hideSummaryModal();
                  handleBiometricAuth();
                }}
                style={styles.summaryConfirmButton}
              >
                <Text style={[styles.summaryConfirmButtonText, { color: '#fff' }]}>
                  {parseFloat(state.amount) > 10 ? 'Authenticate & Send' : 'Send Now'}
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>

      {state.step === 'amount' && (
        <View style={[styles.container, { backgroundColor: colors.surface }]}>
          <Text style={[styles.header, { color: colors.text }]}>Send XLM</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Step 1 of 6: Enter amount and select token
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surfaceElevated }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Amount</Text>
            <TextInput
              style={[
                styles.input,
                {
                  borderColor: colors.border,
                  color: colors.text,
                  backgroundColor: colors.background,
                },
              ]}
              placeholder="0.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="decimal-pad"
              value={state.amount}
              onChangeText={handleAmountChange}
            />

            <Text style={[styles.label, { color: colors.textSecondary, marginTop: Spacing.lg }]}>
              Token
            </Text>
            <View style={styles.tokenSelector}>
              {(['XLM', 'USDC', 'EURC'] as const).map((token) => (
                <Pressable
                  key={token}
                  onPress={() => handleTokenSelect(token)}
                  style={({ pressed }) => [
                    styles.tokenButton,
                    {
                      backgroundColor:
                        state.token === token ? colors.primary : colors.border,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.tokenText,
                      {
                        color:
                          state.token === token ? colors.textInverse : colors.text,
                      },
                    ]}
                  >
                    {token}
                  </Text>
                </Pressable>
              ))}
            </View>

            {state.error && (
              <Text style={[styles.error, { color: '#ef4444' }]}>
                {state.error}
              </Text>
            )}

            <Pressable
              onPress={handlePreview}
              disabled={state.isLoading}
              style={({ pressed }) => [
                styles.actionButton,
                {
                  backgroundColor: state.isLoading
                    ? colors.border
                    : pressed
                      ? colors.primaryLight
                      : colors.primary,
                },
              ]}
            >
              {state.isLoading ? (
                <ActivityIndicator color={colors.textInverse} />
              ) : (
                <Text style={[styles.actionText, { color: colors.textInverse }]}>
                  Next: Scan Recipient
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      )}

      {state.step === 'destination' && (
        <View style={[styles.container, { backgroundColor: colors.surface }]}>
          <Text style={[styles.header, { color: colors.text }]}>Transfer Details</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Step 2 of 7: Enter memo (SEP-29)
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surfaceElevated }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              Recipient Address
            </Text>
            <Text style={[styles.value, { color: colors.text }]}>
              {state.recipientName || state.recipientAddress}
            </Text>

            <Text style={[styles.label, { color: colors.textSecondary, marginTop: Spacing.lg }]}>
              Memo Type
            </Text>
            <View style={styles.memoTypeSelector}>
              {(['text', 'id', 'hash', 'return'] as const).map((type) => (
                <Pressable
                  key={type}
                  onPress={() => handleMemoTypeSelect(type)}
                  style={({ pressed }) => [
                    styles.memoTypeButton,
                    {
                      backgroundColor:
                        state.memoType === type ? colors.primary : colors.border,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.memoTypeText,
                      {
                        color:
                          state.memoType === type ? colors.textInverse : colors.text,
                      },
                    ]}
                  >
                    {type.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.label, { color: colors.textSecondary, marginTop: Spacing.lg }]}>
              {state.memoType === 'text' 
                ? 'Memo Text (max 28 bytes UTF-8)' 
                : state.memoType === 'id'
                ? 'Memo ID (numeric)'
                : 'Memo Hash/Return (64-char hex)'}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  borderColor: colors.border,
                  color: colors.text,
                  backgroundColor: colors.background,
                },
              ]}
              placeholder={state.memoType === 'id' ? 'Enter numeric ID' : 'Enter memo value'}
              placeholderTextColor={colors.textSecondary}
              keyboardType={state.memoType === 'id' ? 'numeric' : 'default'}
              value={state.memo}
              onChangeText={handleMemoChange}
            />

            <Text style={[styles.memoHint, { color: colors.textTertiary }]}>
              {state.memoType === 'text' 
                ? 'Max 28 bytes when UTF-8 encoded'
                : state.memoType === 'id'
                ? 'Must be a number up to 64 bits'
                : 'Must be exactly 64 hex characters'}
            </Text>

            {state.error && (
              <Text style={[styles.error, { color: '#ef4444' }]}>
                {state.error}
              </Text>
            )}

            <Pressable
              onPress={handleMemoSubmit}
              disabled={state.isLoading}
              style={({ pressed }) => [
                styles.actionButton,
                {
                  backgroundColor: state.isLoading
                    ? colors.border
                    : pressed
                      ? colors.primaryLight
                      : colors.primary,
                },
              ]}
            >
              {state.isLoading ? (
                <ActivityIndicator color={colors.textInverse} />
              ) : (
                <Text style={[styles.actionText, { color: colors.textInverse }]}>
                  Next: Review Transfer
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      )}

      {state.step === 'preview' && (
        <View style={[styles.container, { backgroundColor: colors.surface }]}>
          <Text style={[styles.header, { color: colors.text }]}>Confirm Transfer</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Step 3 of 6: Review details
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surfaceElevated }]}>
            <View style={styles.previewRow}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Amount
              </Text>
              <Text style={[styles.value, { color: colors.text }]}>
                {state.amount} {state.token}
              </Text>
            </View>

            <View style={styles.previewRow}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Recipient
              </Text>
              <Text style={[styles.value, { color: colors.text }]}>
                {state.recipientName || state.recipientAddress.slice(0, 12)}...
              </Text>
            </View>

            {state.feeEstimate && (
              <>
                <View style={styles.previewRow}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    Network Fee
                  </Text>
                  <Text style={[styles.value, { color: colors.text }]}>
                    {(state.feeEstimate.totalFee / 10_000_000).toFixed(7)} XLM
                  </Text>
                </View>

                <View
                  style={[
                    styles.previewRow,
                    {
                      borderTopWidth: 1,
                      borderTopColor: colors.border,
                      paddingTopMargin: Spacing.lg,
                    },
                  ]}
                >
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    Total Cost
                  </Text>
                  <Text
                    style={[
                      styles.value,
                      { color: colors.text, fontWeight: FontWeight.bold },
                    ]}
                  >
                    {state.feeEstimate.totalCostInXLM.toFixed(7)} XLM
                  </Text>
                </View>
              </>
            )}

            {state.error && (
              <Text style={[styles.error, { color: '#ef4444' }]}>
                {state.error}
              </Text>
            )}

            <Pressable
              onPress={showSummaryModal}
              disabled={state.isLoading}
              style={({ pressed }) => [
                styles.actionButton,
                {
                  backgroundColor: state.isLoading
                    ? colors.border
                    : pressed
                      ? colors.primaryLight
                      : colors.primary,
                },
              ]}
            >
              {state.isLoading ? (
                <ActivityIndicator color={colors.textInverse} />
              ) : (
                <Text style={[styles.actionText, { color: colors.textInverse }]}>
                  Review Transfer
                </Text>
              )}
            </Pressable>

            <Pressable
              onPress={() => setState((prev) => ({ ...prev, step: 'amount' }))}
              style={({ pressed }) => [
                styles.secondaryButton,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={[styles.secondaryText, { color: colors.primary }]}>
                Back
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {state.step === 'success' && (
        <View style={[styles.container, { backgroundColor: colors.surface }]}>
          <Text style={[styles.header, { color: colors.text }]}>Transfer Complete</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Step 6 of 6: Success
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surfaceElevated }]}>
            <View style={styles.successIcon}>
              <Text style={styles.successText}>✓</Text>
            </View>

            {state.transactionHash && (
              <>
                <Text style={[styles.value, { color: colors.text, textAlign: 'center' }]}>
                  {state.amount} {state.token} sent successfully
                </Text>

                <View style={styles.hashContainer}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    Transaction Hash
                  </Text>
                  <Text
                    style={[styles.hashText, { color: colors.text }]}
                    numberOfLines={2}
                  >
                    {state.transactionHash}
                  </Text>
                </View>

                <Pressable
                  onPress={handleViewTx}
                  style={({ pressed }) => [
                    styles.actionButton,
                    {
                      backgroundColor: pressed
                        ? colors.primaryLight
                        : colors.primary,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.actionText, { color: colors.textInverse }]}>
                    View on Stellar.Expert
                  </Text>
                </Pressable>
              </>
            )}

            <Pressable
              onPress={handleReset}
              style={({ pressed }) => [
                styles.secondaryButton,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={[styles.secondaryText, { color: colors.primary }]}>
                Send Another
              </Text>
            </Pressable>
          </View>
        </View>
      )}
      <QRScannerModal
        visible={state.isScanning}
        onClose={() => setState((prev) => ({ ...prev, isScanning: false }))}
        onScanned={handleQRScanned}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingBottom: Spacing.base },
  container: {
    flex: 1,
    padding: Spacing.base,
  },
  header: {
    fontSize: FontSize['3xl'],
    fontWeight: FontWeight.extrabold,
    marginBottom: Spacing.xs,
  },
  subtitle: {
    fontSize: FontSize.sm,
    marginBottom: Spacing.lg,
    lineHeight: 20,
  },
  card: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.lg,
  },
  label: {
    fontSize: FontSize.xs,
    textTransform: 'uppercase',
    fontWeight: FontWeight.semibold,
    marginBottom: Spacing.sm,
    letterSpacing: 0.5,
  },
  value: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.medium,
    lineHeight: 24,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.sm,
    fontSize: FontSize.base,
    fontWeight: FontWeight.medium,
  },
  tokenSelector: {
    flexDirection: 'row',
    gap: Spacing.sm,
    justifyContent: 'space-around',
  },
  tokenButton: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.lg,
    alignItems: 'center',
  },
  tokenText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  memoTypeSelector: {
    flexDirection: 'row',
    gap: Spacing.sm,
    justifyContent: 'space-around',
  },
  memoTypeButton: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.lg,
    alignItems: 'center',
  },
  memoTypeText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  memoHint: {
    fontSize: FontSize.xs,
    marginTop: Spacing.xs,
    lineHeight: 16,
  },
  error: {
    fontSize: FontSize.sm,
    marginTop: Spacing.sm,
  },
  actionButton: {
    marginTop: Spacing.lg,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.base,
    paddingHorizontal: Spacing.base,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  actionText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  secondaryButton: {
    marginTop: Spacing.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  secondaryText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hashContainer: {
    marginVertical: Spacing.lg,
    padding: Spacing.base,
    borderRadius: Radius.lg,
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
  hashText: {
    fontSize: FontSize.xs,
    fontFamily: 'monospace',
    marginTop: Spacing.xs,
  },
  successIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#10b981',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: Spacing.lg,
  },
  successText: {
    fontSize: FontSize['3xl'],
    color: '#fff',
  },
  // Summary sheet modal styles
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  summarySheet: {
    borderTopLeftRadius: Radius.xl * 2,
    borderTopRightRadius: Radius.xl * 2,
    maxHeight: '85%',
  },
  summaryHeader: {
    padding: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.1)',
  },
  summaryTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryTitle: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.bold,
  },
  summaryClose: {
    fontSize: FontSize['2xl'],
  },
  summaryContent: {
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.05)',
  },
  summaryLabel: {
    fontSize: FontSize.sm,
  },
  summaryValue: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.medium,
  },
  summaryFooter: {
    padding: Spacing.lg,
    gap: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.1)',
  },
  summaryButton: {
    paddingVertical: Spacing.base,
    alignItems: 'center',
    borderRadius: Radius.lg,
  },
  summaryButtonText: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.semibold,
  },
  summaryConfirmButton: {
    paddingVertical: Spacing.base,
    alignItems: 'center',
    borderRadius: Radius.lg,
    backgroundColor: '#10b981',
  },
  summaryConfirmButtonText: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.semibold,
  },
});
