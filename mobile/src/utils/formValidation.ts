/**
 * formValidation — Issues #562, #1387
 * "Leverage specific generalized standard localized Mobile form validations identically securely"
 *
 * Features:
 *  - Comprehensive validation rules for common form fields
 *  - Localized error messages
 *  - Type-safe validation functions
 *  - Secure input sanitization
 *  - Real-time and on-blur validation support
 *  - Custom validation rule composition
 *
 * # Localization (Issue #1387)
 *
 * The default messages are resolved through i18n at validation time, not at
 * module load. A validator built once and reused — which is the normal pattern
 * for a form schema — would otherwise capture whatever locale was active when
 * the module was first imported and keep showing it after the user switches
 * language.
 *
 * An explicit `message` argument still wins, so a caller with field-specific
 * wording is unaffected.
 */

import i18n from '../i18n';

/** Resolve a validation message: explicit argument first, else the locale. */
function message(
  explicit: string | undefined,
  key: string,
  params?: Record<string, string | number>,
): string {
  return explicit ?? i18n.t(`validation.${key}`, params);
}

// ─── Validation Result ────────────────────────────────────────────────────────

export interface ValidationResult {
  isValid: boolean;
  error?: string;
}

export type ValidatorFn = (value: string) => ValidationResult;

// ─── Core Validators ──────────────────────────────────────────────────────────

export const Validators = {
  /**
   * Required field validator
   */
  required: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const trimmed = value.trim();
      return {
        isValid: trimmed.length > 0,
        error: trimmed.length > 0 ? undefined : message(explicitMessage, 'required'),
      };
    };
  },

  /**
   * Email validator with RFC 5322 compliance
   */
  email: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const isValid = emailRegex.test(value.trim());
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'email'),
      };
    };
  },

  /**
   * Minimum length validator
   */
  minLength: (min: number, explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const isValid = value.length >= min;
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'minLength', { min }),
      };
    };
  },

  /**
   * Maximum length validator
   */
  maxLength: (max: number, explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const isValid = value.length <= max;
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'maxLength', { max }),
      };
    };
  },

  /**
   * Pattern validator with custom regex
   */
  pattern: (regex: RegExp, explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const isValid = regex.test(value);
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'pattern'),
      };
    };
  },

  /**
   * Password strength validator
   * Requires: min 8 chars, 1 uppercase, 1 lowercase, 1 number, 1 special char
   */
  password: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const hasMinLength = value.length >= 8;
      const hasUppercase = /[A-Z]/.test(value);
      const hasLowercase = /[a-z]/.test(value);
      const hasNumber = /\d/.test(value);
      const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(value);

      const isValid = hasMinLength && hasUppercase && hasLowercase && hasNumber && hasSpecial;

      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'password'),
      };
    };
  },

  /**
   * Phone number validator (international format)
   */
  phone: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      // Accepts formats: +1234567890, (123) 456-7890, 123-456-7890
      const phoneRegex = /^[\+]?[(]?[0-9]{1,4}[)]?[-\s\.]?[(]?[0-9]{1,4}[)]?[-\s\.]?[0-9]{1,9}$/;
      const isValid = phoneRegex.test(value.replace(/\s/g, ''));
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'phone'),
      };
    };
  },

  /**
   * URL validator
   */
  url: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      try {
        new URL(value);
        return { isValid: true };
      } catch {
        return { isValid: false, error: message(explicitMessage, 'url') };
      }
    };
  },

  /**
   * Numeric validator
   */
  numeric: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const isValid = !isNaN(Number(value)) && value.trim() !== '';
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'numeric'),
      };
    };
  },

  /**
   * Range validator (for numbers)
   */
  range: (min: number, max: number, explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const num = Number(value);
      const isValid = !isNaN(num) && num >= min && num <= max;
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'range', { min, max }),
      };
    };
  },

  /**
   * Match validator (for password confirmation)
   */
  match: (compareValue: string, explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const isValid = value === compareValue;
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'match'),
      };
    };
  },

  /**
   * Stellar address validator
   */
  stellarAddress: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      // Stellar addresses start with G and are 56 characters
      const stellarRegex = /^G[A-Z2-7]{55}$/;
      const isValid = stellarRegex.test(value.trim());
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'stellarAddress'),
      };
    };
  },

  /**
   * Username validator (alphanumeric, underscore, hyphen)
   */
  username: (explicitMessage?: string): ValidatorFn => {
    return (value: string) => {
      const usernameRegex = /^[a-zA-Z0-9_-]+$/;
      const isValid = usernameRegex.test(value);
      return {
        isValid,
        error: isValid ? undefined : message(explicitMessage, 'username'),
      };
    };
  },
};

// ─── Validator Composition ────────────────────────────────────────────────────

/**
 * Compose multiple validators into a single validator
 */
export function composeValidators(...validators: ValidatorFn[]): ValidatorFn {
  return (value: string) => {
    for (const validator of validators) {
      const result = validator(value);
      if (!result.isValid) {
        return result;
      }
    }
    return { isValid: true };
  };
}

// ─── Input Sanitization ───────────────────────────────────────────────────────

export const Sanitizers = {
  /**
   * Remove HTML tags and script content
   */
  stripHtml: (value: string): string => {
    // Drop whole <script>/<style> blocks first, then every remaining tag, then
    // any stray angle bracket, so a split or nested tag cannot reassemble.
    return value
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/[<>]/g, '');
  },

  /**
   * Trim whitespace
   */
  trim: (value: string): string => {
    return value.trim();
  },

  /**
   * Remove special characters (keep alphanumeric and spaces)
   */
  alphanumeric: (value: string): string => {
    return value.replace(/[^a-zA-Z0-9\s]/g, '');
  },

  /**
   * Normalize phone number (remove non-numeric except +)
   */
  phone: (value: string): string => {
    return value.replace(/[^\d+]/g, '');
  },

  /**
   * Lowercase
   */
  lowercase: (value: string): string => {
    return value.toLowerCase();
  },

  /**
   * Uppercase
   */
  uppercase: (value: string): string => {
    return value.toUpperCase();
  },

  /**
   * Remove leading/trailing slashes from URL paths
   */
  urlPath: (value: string): string => {
    return value.replace(/^\/+|\/+$/g, '');
  },
};

// ─── Form Field State ─────────────────────────────────────────────────────────

export interface FormFieldState {
  value: string;
  error?: string;
  touched: boolean;
  dirty: boolean;
}

export interface FormState {
  [key: string]: FormFieldState;
}

// ─── Form Validation Helper ───────────────────────────────────────────────────

export class FormValidator {
  private validators: Map<string, ValidatorFn>;
  private sanitizers: Map<string, (value: string) => string>;

  constructor() {
    this.validators = new Map();
    this.sanitizers = new Map();
  }

  /**
   * Register a validator for a field
   */
  addValidator(fieldName: string, validator: ValidatorFn): this {
    this.validators.set(fieldName, validator);
    return this;
  }

  /**
   * Register a sanitizer for a field
   */
  addSanitizer(fieldName: string, sanitizer: (value: string) => string): this {
    this.sanitizers.set(fieldName, sanitizer);
    return this;
  }

  /**
   * Validate a single field
   */
  validateField(fieldName: string, value: string): ValidationResult {
    const validator = this.validators.get(fieldName);
    if (!validator) {
      return { isValid: true };
    }
    return validator(value);
  }

  /**
   * Sanitize a single field
   */
  sanitizeField(fieldName: string, value: string): string {
    const sanitizer = this.sanitizers.get(fieldName);
    return sanitizer ? sanitizer(value) : value;
  }

  /**
   * Validate entire form
   */
  validateForm(formState: FormState): { isValid: boolean; errors: Record<string, string> } {
    const errors: Record<string, string> = {};
    let isValid = true;

    for (const [fieldName, fieldState] of Object.entries(formState)) {
      const result = this.validateField(fieldName, fieldState.value);
      if (!result.isValid && result.error) {
        errors[fieldName] = result.error;
        isValid = false;
      }
    }

    return { isValid, errors };
  }
}

// ─── Common Form Configurations ───────────────────────────────────────────────

export const CommonValidators = {
  loginEmail: composeValidators(
    Validators.required('Email is required'),
    Validators.email()
  ),

  loginPassword: Validators.required('Password is required'),

  signupEmail: composeValidators(
    Validators.required('Email is required'),
    Validators.email()
  ),

  signupPassword: composeValidators(
    Validators.required('Password is required'),
    Validators.password()
  ),

  signupUsername: composeValidators(
    Validators.required('Username is required'),
    Validators.minLength(3, 'Username must be at least 3 characters'),
    Validators.maxLength(20, 'Username must be less than 20 characters'),
    Validators.username()
  ),

  profileBio: composeValidators(
    Validators.maxLength(500, 'Bio must be less than 500 characters')
  ),

  bountyTitle: composeValidators(
    Validators.required('Title is required'),
    Validators.minLength(10, 'Title must be at least 10 characters'),
    Validators.maxLength(100, 'Title must be less than 100 characters')
  ),

  bountyBudget: composeValidators(
    Validators.required('Budget is required'),
    Validators.numeric(),
    Validators.range(1, 1000000, 'Budget must be between 1 and 1,000,000')
  ),
};
