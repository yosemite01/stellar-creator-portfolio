import { ChatTranslationService } from '../ChatTranslationService';
import { apiClient } from '../ApiClient';

jest.mock('../ApiClient', () => ({
  apiClient: {
    translateMessage: jest.fn(),
  },
}));

const api = apiClient as jest.Mocked<typeof apiClient>;

afterEach(() => {
  jest.clearAllMocks();
  ChatTranslationService.clearCache();
});

describe('ChatTranslationService', () => {
  it('translates arbitrary text through the backend client', async () => {
    api.translateMessage.mockResolvedValue({ translatedText: 'Bonjour' });

    const result = await ChatTranslationService.translate('Hello world', 'fr');

    expect(api.translateMessage).toHaveBeenCalledWith({
      text: 'Hello world',
      sourceLocale: 'en',
      targetLocale: 'fr',
    });
    expect(result).toEqual({
      translatedText: 'Bonjour',
      sourceLocale: 'en',
      targetLocale: 'fr',
      cached: false,
    });
  });

  it('caches translations per message, source locale, and target locale', async () => {
    api.translateMessage.mockResolvedValue({ translatedText: 'Hola' });

    await ChatTranslationService.translate('Hello', 'es');
    const cached = await ChatTranslationService.translate('Hello', 'es');
    await ChatTranslationService.translate('Hello', 'fr');
    await ChatTranslationService.translate('Hello', 'es', 'fr');

    expect(api.translateMessage).toHaveBeenCalledTimes(3);
    expect(cached.cached).toBe(true);
    expect(cached.translatedText).toBe('Hola');
  });

  it('does not call the backend for same-locale or empty text', async () => {
    await expect(ChatTranslationService.translate('Hello', 'en')).resolves.toMatchObject({
      translatedText: 'Hello',
      cached: true,
    });
    await expect(ChatTranslationService.translate('   ', 'es')).resolves.toMatchObject({
      translatedText: '   ',
      cached: true,
    });
    expect(api.translateMessage).not.toHaveBeenCalled();
  });

  it('propagates backend failures and does not cache them', async () => {
    api.translateMessage.mockRejectedValueOnce(new Error('Translation unavailable'));

    await expect(ChatTranslationService.translate('Hello', 'es')).rejects.toThrow(
      'Translation unavailable',
    );

    api.translateMessage.mockResolvedValueOnce({ translatedText: 'Hola' });
    await expect(ChatTranslationService.translate('Hello', 'es')).resolves.toMatchObject({
      translatedText: 'Hola',
      cached: false,
    });
    expect(api.translateMessage).toHaveBeenCalledTimes(2);
  });
});
