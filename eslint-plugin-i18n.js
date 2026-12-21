/**
 * ESLint plugin to catch hardcoded user-facing English strings in JSX (Issue #2003).
 *
 * Rule: i18n/no-literal-string
 *
 * Flags non-empty JSXText containing alphabetic characters as well as literal
 * string values on user-facing attributes (`aria-label`, `placeholder`, `title`,
 * `alt`). Dynamic expressions using `t(...)` are allowed.
 */

const TRANSLATABLE_ATTRS = new Set(['aria-label', 'placeholder', 'title', 'alt']);

function hasTranslatableWords(text) {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return /[A-Za-z]/.test(trimmed);
}

const i18nPlugin = {
  rules: {
    'no-literal-string': {
      meta: {
        type: 'suggestion',
        docs: {
          description: 'Disallow hardcoded user-facing strings in JSX; use useI18n().t() instead.',
          recommended: false,
        },
        schema: [],
        messages: {
          noLiteralText:
            'Avoid hardcoded text "{{text}}" in JSX. Extract it to public/locales/*.json and render with t(...).',
          noLiteralAttr:
            'Avoid hardcoded "{{attr}}" value "{{text}}". Extract it to public/locales/*.json and pass t(...).',
        },
      },
      create(context) {
        return {
          JSXText(node) {
            if (hasTranslatableWords(node.value)) {
              context.report({
                node,
                messageId: 'noLiteralText',
                data: { text: node.value.trim().slice(0, 40) },
              });
            }
          },
          JSXAttribute(node) {
            if (!node.name || node.name.type !== 'JSXIdentifier') return;
            const attrName = node.name.name;
            if (!TRANSLATABLE_ATTRS.has(attrName)) return;

            if (node.value && node.value.type === 'Literal' && typeof node.value.value === 'string') {
              if (hasTranslatableWords(node.value.value)) {
                context.report({
                  node: node.value,
                  messageId: 'noLiteralAttr',
                  data: { attr: attrName, text: node.value.value.trim().slice(0, 40) },
                });
              }
            } else if (
              node.value &&
              node.value.type === 'JSXExpressionContainer' &&
              node.value.expression.type === 'Literal' &&
              typeof node.value.expression.value === 'string' &&
              hasTranslatableWords(node.value.expression.value)
            ) {
              context.report({
                node: node.value.expression,
                messageId: 'noLiteralAttr',
                data: { attr: attrName, text: node.value.expression.value.trim().slice(0, 40) },
              });
            }
          },
        };
      },
    },
  },
};

export default i18nPlugin;
