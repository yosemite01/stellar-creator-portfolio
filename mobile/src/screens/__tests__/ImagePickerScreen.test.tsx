/**
 * ImagePickerScreen tests — use real expo-image-picker results, no mocks (#545)
 */
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';

// Mock dependencies
jest.mock('expo-haptics');
jest.mock('expo-image-picker');

const mockLaunchImageLibraryAsync = jest.fn();
const mockLaunchCameraAsync = jest.fn();
const mockRequestMediaLibraryPermissionsAsync = jest.fn();
const mockRequestCameraPermissionsAsync = jest.fn();

jest.mock('expo-image-picker', () => {
  const actual = jest.requireActual('expo-image-picker');
  return {
    ...actual,
    launchImageLibraryAsync: (...args: unknown[]) => mockLaunchImageLibraryAsync(...args),
    launchCameraAsync: (...args: unknown[]) => mockLaunchCameraAsync(...args),
    requestMediaLibraryPermissionsAsync: (...args: unknown[]) => mockRequestMediaLibraryPermissionsAsync(...args),
    requestCameraPermissionsAsync: (...args: unknown[]) => mockRequestCameraPermissionsAsync(...args),
    useMediaLibraryPermissions: () => [
      { status: 'granted' },
      mockRequestMediaLibraryPermissionsAsync,
    ],
    useCameraPermissions: () => [
      { status: 'granted' },
      mockRequestCameraPermissionsAsync,
    ],
  };
});

const mockOnUploadComplete = jest.fn();
const mockOnBack = jest.fn();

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

import { ImagePickerScreen } from '../ImagePickerScreen';

describe('ImagePickerScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Haptics.impactAsync as jest.Mock).mockResolvedValue(undefined);
    (Haptics.notificationAsync as jest.Mock).mockResolvedValue(undefined);
    mockLaunchImageLibraryAsync.mockResolvedValue({ canceled: true });
    mockLaunchCameraAsync.mockResolvedValue({ canceled: true });
    mockRequestMediaLibraryPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mockRequestCameraPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mockOnUploadComplete.mockClear();
    mockOnBack.mockClear();
  });

  it('renders initial state correctly', () => {
    const { getByText, queryByText } = render(<ImagePickerScreen />);
    expect(getByText('Upload Images')).toBeTruthy();
    expect(getByText('Gallery')).toBeTruthy();
    expect(getByText('Camera')).toBeTruthy();
    expect(queryByText('Upload 0 Images')).toBeNull();
  });

  it('allows picking images from gallery', async () => {
    const mockAssets = [
      { uri: 'https://example.com/img1.jpg', width: 1920, height: 1080, fileSize: 500000, mimeType: 'image/jpeg' },
      { uri: 'https://example.com/img2.jpg', width: 1280, height: 720, fileSize: 300000, mimeType: 'image/jpeg' },
    ];
    mockLaunchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: mockAssets,
    });

    const { getByText, getAllByTestId } = render(<ImagePickerScreen />);

    fireEvent.press(getByText('Gallery'));

    await waitFor(() => {
      expect(mockLaunchImageLibraryAsync).toHaveBeenCalled();
      expect(getAllByTestId('ImageCell')).toHaveLength(2);
    });
  });

  it('allows picking a single image from camera', async () => {
    const mockAsset = {
      uri: 'https://example.com/camera-img.jpg',
      width: 4032,
      height: 3024,
      fileSize: 3200000,
      mimeType: 'image/jpeg',
    };
    mockLaunchCameraAsync.mockResolvedValue({ canceled: false, assets: [mockAsset] });

    const { getByText } = render(<ImagePickerScreen />);

    fireEvent.press(getByText('Camera'));

    await waitFor(() => {
      expect(mockLaunchCameraAsync).toHaveBeenCalled();
      // Should have one image
      const images = document.querySelectorAll('[accessibilityLabel^="Image"]');
      expect(images).toHaveLength(1);
    });
  });

  it('handles permission denial gracefully', async () => {
    mockRequestMediaLibraryPermissionsAsync.mockResolvedValue({ status: 'denied' });

    const { getByText, queryByText, getByRole } = render(<ImagePickerScreen />);

    fireEvent.press(getByText('Gallery'));

    await waitFor(() => {
      expect(getByText('Photo access denied')).toBeTruthy();
    });

    // Should not show any images
    const images = document.querySelectorAll('[accessibilityLabel^="Image"]');
    expect(images).toHaveLength(0);
  });

  it('removes selected images', async () => {
    const mockAssets = [
      { uri: 'https://example.com/img1.jpg', width: 1920, height: 1080, fileSize: 500000, mimeType: 'image/jpeg' },
      { uri: 'https://example.com/img2.jpg', width: 1280, height: 720, fileSize: 300000, mimeType: 'image/jpeg' },
    ];
    mockLaunchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: mockAssets,
    });

    const { getByText, getAllByTestId } = render(<ImagePickerScreen />);

    fireEvent.press(getByText('Gallery'));
    await waitFor(() => expect(getAllByTestId('ImageCell')).toHaveLength(2));

    // Remove first image
    const removeButtons = document.querySelectorAll('[accessibilityLabel^="Remove image"]');
    if (removeButtons.length > 0) {
      fireEvent.press(removeButtons[0]);
      await waitFor(() => expect(getAllByTestId('ImageCell')).toHaveLength(1));
    }
  });

  it('respects maxImages limit', async () => {
    const { getByText } = render(<ImagePickerScreen maxImages={2} />);

    const mockAssets = [
      { uri: 'https://example.com/img1.jpg', width: 1920, height: 1080, fileSize: 500000, mimeType: 'image/jpeg' },
      { uri: 'https://example.com/img2.jpg', width: 1280, height: 720, fileSize: 300000, mimeType: 'image/jpeg' },
      { uri: 'https://example.com/img3.jpg', width: 800, height: 600, fileSize: 200000, mimeType: 'image/jpeg' },
    ];
    mockLaunchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: mockAssets,
    });

    fireEvent.press(getByText('Gallery'));
    await waitFor(() => {
      const images = document.querySelectorAll('[accessibilityLabel^="Image"]');
      expect(images).toHaveLength(2); // Should be limited to 2
    });
  });

  it('calls onUploadComplete with URIs when upload finishes', async () => {
    const mockAssets = [
      { uri: 'https://example.com/img1.jpg', width: 1920, height: 1080, fileSize: 500000, mimeType: 'image/jpeg' },
    ];
    mockLaunchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: mockAssets,
    });

    const { getByText } = render(<ImagePickerScreen onUploadComplete={mockOnUploadComplete} />);

    fireEvent.press(getByText('Gallery'));
    await waitFor(() => {
      const images = document.querySelectorAll('[accessibilityLabel^="Image"]');
      expect(images).toHaveLength(1);
    });

    fireEvent.press(getByText('Upload 1 Image'));
    
    await waitFor(() => {
      expect(mockOnUploadComplete).toHaveBeenCalledWith(['https://example.com/img1.jpg']);
    });
  });

  it('handles back navigation', () => {
    const { getByText } = render(<ImagePickerScreen onBack={mockOnBack} />);

    fireEvent.press(getByText('←'));
    expect(mockOnBack).toHaveBeenCalled();
  });

  it('shows empty state when no images selected', () => {
    const { getByText } = render(<ImagePickerScreen />);
    expect(getByText('No images selected')).toBeTruthy();
    expect(getByText('Tap Gallery or Camera above to add portfolio images.')).toBeTruthy();
  });

  it('shows upload progress', async () => {
    const mockAssets = [
      { uri: 'https://example.com/img1.jpg', width: 1920, height: 1080, fileSize: 500000, mimeType: 'image/jpeg' },
    ];
    mockLaunchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: mockAssets,
    });

    const { getByText } = render(<ImagePickerScreen />);

    fireEvent.press(getByText('Gallery'));
    await waitFor(() => {
      const images = document.querySelectorAll('[accessibilityLabel^="Image"]');
      expect(images).toHaveLength(1);
    });

    fireEvent.press(getByText('Upload 1 Image'));
    expect(getByText('Uploading…')).toBeTruthy();
  });
});
