const FORBIDDEN_CLASSNAME_REGEX =
  /\[[^\]]+\]|\btransition-all\b|\b(?:bg|text|border|ring|outline|accent|decoration|shadow|caret|fill|stroke|from|via|to|divide|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d+)?(?:\/\d+)?\b/;

const ROUTE_METHOD_REGEX = /^(get|post|put|patch|delete|all|on|route|use)$/;
const ROUTER_NAME_REGEX = /^(app|router|hono|server|api)$/i;

function unwrapExpression(node) {
  let current = node;
  while (
    current &&
    (current.type === "TSAsExpression" ||
      current.type === "TSSatisfiesExpression" ||
      current.type === "TSNonNullExpression" ||
      current.type === "TSTypeAssertion" ||
      current.type === "ParenthesizedExpression")
  ) {
    current = current.expression;
  }
  return current;
}

function evaluateStaticString(node, stringVars, depth = 0) {
  if (!node || depth > 8) {
    return null;
  }
  const expr = unwrapExpression(node);
  if (expr.type === "Literal" && typeof expr.value === "string") {
    return expr.value;
  }
  if (expr.type === "Identifier") {
    const bound = stringVars.get(expr.name);
    if (!bound || bound.length !== 1) {
      return null;
    }
    return evaluateStaticString(bound[0], stringVars, depth + 1);
  }
  if (expr.type === "BinaryExpression" && expr.operator === "+") {
    const left = evaluateStaticString(expr.left, stringVars, depth + 1);
    const right = evaluateStaticString(expr.right, stringVars, depth + 1);
    return left !== null && right !== null ? left + right : null;
  }
  if (expr.type === "TemplateLiteral") {
    let acc = "";
    for (let i = 0; i < expr.quasis.length; i += 1) {
      acc += expr.quasis[i]?.value?.raw ?? "";
      if (i < expr.expressions.length) {
        const part = evaluateStaticString(expr.expressions[i], stringVars, depth + 1);
        if (part === null) {
          return null;
        }
        acc += part;
      }
    }
    return acc;
  }
  return null;
}

function collectFunctionReturns(fnNode, out) {
  if (!fnNode || !fnNode.body) {
    return;
  }
  if (fnNode.body.type !== "BlockStatement") {
    out.push(fnNode.body);
    return;
  }
  const stack = [...fnNode.body.body];
  while (stack.length > 0) {
    const stmt = stack.pop();
    if (!stmt || typeof stmt !== "object") {
      continue;
    }
    if (stmt.type === "ReturnStatement" && stmt.argument) {
      out.push(stmt.argument);
      continue;
    }
    for (const key of Object.keys(stmt)) {
      if (key === "parent") {
        continue;
      }
      const val = stmt[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item.type === "string" && item.type !== "FunctionDeclaration") {
            stack.push(item);
          }
        }
      } else if (
        val &&
        typeof val.type === "string" &&
        val.type !== "FunctionDeclaration" &&
        val.type !== "FunctionExpression" &&
        val.type !== "ArrowFunctionExpression"
      ) {
        stack.push(val);
      }
    }
  }
}

function collectBindings(programNode) {
  const varExprs = new Map();
  const fnReturns = new Map();

  const recordVar = (name, init) => {
    if (!name || !init) {
      return;
    }
    const list = varExprs.get(name) ?? [];
    list.push(init);
    varExprs.set(name, list);
  };

  const stack = [...programNode.body];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== "object") {
      continue;
    }
    if (node.type === "VariableDeclarator" && node.id?.type === "Identifier" && node.init) {
      const unwrapped = unwrapExpression(node.init);
      if (unwrapped.type === "ArrowFunctionExpression" || unwrapped.type === "FunctionExpression") {
        const returns = [];
        collectFunctionReturns(unwrapped, returns);
        fnReturns.set(node.id.name, returns);
      } else {
        recordVar(node.id.name, unwrapped);
      }
    } else if (
      node.type === "AssignmentExpression" &&
      node.left?.type === "Identifier" &&
      node.right
    ) {
      recordVar(node.left.name, unwrapExpression(node.right));
    } else if (node.type === "FunctionDeclaration" && node.id?.type === "Identifier") {
      const returns = [];
      collectFunctionReturns(node, returns);
      fnReturns.set(node.id.name, returns);
    }

    for (const key of Object.keys(node)) {
      if (key === "parent") {
        continue;
      }
      const val = node[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item.type === "string") {
            stack.push(item);
          }
        }
      } else if (val && typeof val.type === "string") {
        stack.push(val);
      }
    }
  }

  return { varExprs, fnReturns };
}

function checkClassNameExpression(rootExpr, varExprs, fnReturns, reportNode, context) {
  const visited = new Set();
  const queue = [rootExpr];

  while (queue.length > 0) {
    const raw = queue.shift();
    if (!raw || visited.has(raw)) {
      continue;
    }
    visited.add(raw);
    const expr = unwrapExpression(raw);

    const staticText = evaluateStaticString(expr, varExprs);
    if (staticText !== null && FORBIDDEN_CLASSNAME_REGEX.test(staticText)) {
      context.report({ node: reportNode, messageId: "forbiddenClassName" });
      return;
    }

    if (expr.type === "Literal" && typeof expr.value === "string") {
      if (FORBIDDEN_CLASSNAME_REGEX.test(expr.value)) {
        context.report({ node: reportNode, messageId: "forbiddenClassName" });
        return;
      }
    } else if (expr.type === "TemplateLiteral") {
      for (const quasi of expr.quasis) {
        if (FORBIDDEN_CLASSNAME_REGEX.test(quasi.value.raw)) {
          context.report({ node: reportNode, messageId: "forbiddenClassName" });
          return;
        }
      }
      queue.push(...expr.expressions);
    } else if (expr.type === "BinaryExpression" && expr.operator === "+") {
      queue.push(expr.left, expr.right);
    } else if (expr.type === "ConditionalExpression") {
      queue.push(expr.consequent, expr.alternate);
    } else if (expr.type === "LogicalExpression") {
      queue.push(expr.left, expr.right);
    } else if (expr.type === "ArrayExpression") {
      for (const el of expr.elements) {
        if (el) {
          queue.push(el.type === "SpreadElement" ? el.argument : el);
        }
      }
    } else if (expr.type === "ObjectExpression") {
      for (const prop of expr.properties) {
        queue.push(prop.type === "SpreadElement" ? prop.argument : prop.value);
      }
    } else if (expr.type === "MemberExpression") {
      queue.push(expr.object);
    } else if (expr.type === "CallExpression") {
      queue.push(...expr.arguments);
      if (expr.callee.type === "MemberExpression") {
        queue.push(expr.callee.object);
      } else if (expr.callee.type === "Identifier") {
        const returns = fnReturns.get(expr.callee.name);
        if (returns) {
          queue.push(...returns);
        }
      }
    } else if (expr.type === "Identifier") {
      const bound = varExprs.get(expr.name);
      if (bound) {
        queue.push(...bound);
      }
    }
  }
}

function isHonoConstructor(expr, honoIds) {
  const unwrapped = unwrapExpression(expr);
  if (!unwrapped) {
    return false;
  }
  if (unwrapped.type === "NewExpression" && unwrapped.callee?.type === "Identifier") {
    return unwrapped.callee.name === "Hono";
  }
  if (unwrapped.type === "Identifier") {
    return honoIds.has(unwrapped.name);
  }
  if (
    unwrapped.type === "CallExpression" &&
    unwrapped.callee?.type === "MemberExpression"
  ) {
    return isHonoConstructor(unwrapped.callee.object, honoIds);
  }
  return false;
}

const noForbiddenClassNameRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce semantic-token-only JSX className usage without arbitrary brackets, transition-all, or default Tailwind palette colors.",
    },
    messages: {
      forbiddenClassName:
        "JSX className must use semantic design tokens only (arbitrary brackets, transition-all, and default Tailwind palette colors are forbidden).",
    },
    schema: [],
  },
  create(context) {
    let bindings = { varExprs: new Map(), fnReturns: new Map() };
    return {
      Program(node) {
        bindings = collectBindings(node);
      },
      JSXAttribute(node) {
        if (node.name?.type !== "JSXIdentifier" || node.name.name !== "className" || !node.value) {
          return;
        }
        const expr =
          node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        checkClassNameExpression(expr, bindings.varExprs, bindings.fnReturns, node, context);
      },
    };
  },
};

const noRawHonoRoutesRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow raw Hono route/middleware registration outside worker/http/defineRoute.ts.",
    },
    messages: {
      rawRouteCall:
        "Raw Hono route/middleware registration is forbidden; define all routes through worker/http/defineRoute.ts.",
    },
    schema: [
      {
        type: "object",
        properties: {
          forbidCallbackRouteCalls: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const forbidCallbacks = context.options[0]?.forbidCallbackRouteCalls === true;
    const honoIds = new Set();
    let varExprs = new Map();

    return {
      Program(node) {
        const collected = collectBindings(node);
        varExprs = collected.varExprs;
        for (let pass = 0; pass < 3; pass += 1) {
          for (const [name, exprs] of varExprs.entries()) {
            if (exprs.some((expr) => isHonoConstructor(expr, honoIds))) {
              honoIds.add(name);
            }
          }
        }
      },
      CallExpression(node) {
        if (node.callee.type !== "MemberExpression" || node.callee.property.type !== "Identifier") {
          return;
        }
        const methodName = node.callee.property.name;
        if (!ROUTE_METHOD_REGEX.test(methodName)) {
          return;
        }

        const receiver = unwrapExpression(node.callee.object);
        const isHonoReceiver = isHonoConstructor(receiver, honoIds);
        const isNamedRouter =
          receiver?.type === "Identifier" && ROUTER_NAME_REGEX.test(receiver.name);

        const firstArg = node.arguments[0];
        const firstArgPath = firstArg ? evaluateStaticString(firstArg, varExprs) : null;
        const hasLeadingSlashPath = typeof firstArgPath === "string" && firstArgPath.startsWith("/");

        const hasCallbackArg =
          forbidCallbacks &&
          node.arguments.some(
            (arg) => arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression",
          );

        if (isHonoReceiver || isNamedRouter || hasLeadingSlashPath || hasCallbackArg) {
          context.report({ node, messageId: "rawRouteCall" });
        }
      },
    };
  },
};

// A colour or a size written out by hand. Parts filled from a variable (`oklch(${x}% ...)`) and `var(--token)` pass.
const RAW_STYLE_VALUE_REGEX = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|\b(?:oklch|oklab|lch|lab|hwb)\(\s*[\d.]|(?<![\w-])(?!0(?:px|rem|em)\b)\d*\.?\d+(?:px|rem|em|pt)\b|^(?:red|green|blue|black|white|gr[ae]y|orange|yellow|purple|pink)$/i;

/** Every written value inside a `style` object, through ternaries, joins, templates and local names. */
function hasRawStyleValue(node, bindings, seen = new Set()) {
  if (!node || seen.has(node)) return false;
  seen.add(node);
  const next = (child) => hasRawStyleValue(child, bindings, seen);
  const expr = unwrapExpression(node);
  switch (expr.type) {
    case "Literal":
      if (typeof expr.value === "number") return expr.value !== 0;
      return typeof expr.value === "string" && RAW_STYLE_VALUE_REGEX.test(expr.value);
    case "TemplateLiteral":
      return expr.quasis.some((quasi) => RAW_STYLE_VALUE_REGEX.test(quasi.value.raw));
    case "ConditionalExpression":
      return next(expr.consequent) || next(expr.alternate);
    case "LogicalExpression":
      return next(expr.left) || next(expr.right);
    case "ObjectExpression":
      return expr.properties.some((prop) => next(prop.type === "SpreadElement" ? prop.argument : prop.value));
    case "Identifier":
      return (bindings.varExprs.get(expr.name) ?? []).some(next);
    default:
      // Arithmetic and calls work out a position from data; their numbers are not sizes.
      return false;
  }
}

const noRawStyleValueRule = {
  meta: {
    type: "problem",
    docs: { description: "Inline style values come from data or tokens, never a hand-written colour or size." },
    messages: { raw: "Inline style holds a hand-written colour or size. Use a token class or var(--token)." },
    schema: [],
  },
  create(context) {
    let bindings = { varExprs: new Map(), fnReturns: new Map() };
    return {
      Program(node) {
        bindings = collectBindings(node);
      },
      JSXAttribute(node) {
        if (node.name?.name !== "style" || node.value?.type !== "JSXExpressionContainer") return;
        if (hasRawStyleValue(node.value.expression, bindings)) context.report({ node, messageId: "raw" });
      },
    };
  },
};

export default {
  rules: {
    "no-raw-style-value": noRawStyleValueRule,
    "no-forbidden-classname": noForbiddenClassNameRule,
    "no-raw-hono-routes": noRawHonoRoutesRule,
  },
};
