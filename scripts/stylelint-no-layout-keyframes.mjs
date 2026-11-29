import stylelint from "stylelint";

const ruleName = "euno/no-layout-keyframes";
const messages = stylelint.utils.ruleMessages(ruleName, {
  rejected: (prop) =>
    `Animating layout property "${prop}" inside @keyframes is forbidden; animate only transform or opacity.`,
});

const FORBIDDEN_LAYOUT_PROPS =
  /^(width|height|min-width|max-width|min-height|max-height|top|left|right|bottom|margin|margin-top|margin-right|margin-bottom|margin-left|padding|padding-top|padding-right|padding-bottom|padding-left)$/i;

const plugin = stylelint.createPlugin(ruleName, (primaryOption) => {
  return (root, result) => {
    const validOptions = stylelint.utils.validateOptions(result, ruleName, {
      actual: primaryOption,
      possible: [true],
    });
    if (!validOptions) {
      return;
    }

    root.walkAtRules(/^keyframes$/i, (atRule) => {
      atRule.walkDecls((decl) => {
        if (FORBIDDEN_LAYOUT_PROPS.test(decl.prop)) {
          stylelint.utils.report({
            message: messages.rejected(decl.prop),
            node: decl,
            result,
            ruleName,
          });
        }
      });
    });
  };
});

plugin.ruleName = ruleName;
plugin.messages = messages;

export default plugin;
