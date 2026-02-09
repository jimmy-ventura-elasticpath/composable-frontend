#!/usr/bin/env ts-node

import fs from "fs-extra";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

type ShippingAgentAnswers = {
  projectDirectory: string;
  packageName: string;
  currencyCode: string;
  standardLabel: string;
  expressLabel: string;
  standardShippingType: string;
  expressShippingType: string;
  standardAmount: number;
  expressAmount: number;
  freeShippingThreshold: number;
  includeTaxInShippingPrice: boolean;
  applyFreeShippingToExpress: boolean;
};

type CliOptions = {
  nonInteractive: boolean;
  overrides: Partial<ShippingAgentAnswers>;
};

const DEFAULT_ANSWERS: Omit<ShippingAgentAnswers, "packageName"> = {
  projectDirectory: "shipping-groups",
  currencyCode: "USD",
  standardLabel: "Standard",
  expressLabel: "Express",
  standardShippingType: "standard",
  expressShippingType: "express",
  standardAmount: 500,
  expressAmount: 2200,
  freeShippingThreshold: 2000,
  includeTaxInShippingPrice: true,
  applyFreeShippingToExpress: false,
};

function toSafePackageName(rawValue: string): string {
  return rawValue.replace(/[\\/]/g, "-").replace(/[^a-zA-Z0-9_-]/g, "-");
}

function derivePackageName(projectDirectory: string): string {
  const candidate = toSafePackageName(projectDirectory);
  return candidate || "shipping-groups";
}

function parseNumberFlag(flagName: string, rawValue: string): number {
  const value = Number(rawValue);
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new Error(`Expected a number for --${flagName}`);
  }
  return Math.round(value);
}

function parseBooleanFlag(flagName: string, rawValue: string): boolean {
  const normalized = normalizeYesNo(rawValue);
  if (normalized === undefined) {
    throw new Error(`Expected true/false for --${flagName}`);
  }
  return normalized;
}

function parseCliOptions(argv: string[]): CliOptions {
  const options: CliOptions = {
    nonInteractive: false,
    overrides: {},
  };

  for (const arg of argv) {
    if (arg === "--non-interactive") {
      options.nonInteractive = true;
      continue;
    }

    if (!arg.startsWith("--")) {
      continue;
    }

    const equalsIndex = arg.indexOf("=");
    if (equalsIndex < 0) {
      throw new Error(
        `Invalid flag format "${arg}". Use --flag=value or --non-interactive.`,
      );
    }

    const key = arg.slice(2, equalsIndex);
    const value = arg.slice(equalsIndex + 1);

    switch (key) {
      case "project-directory":
        options.overrides.projectDirectory = value;
        break;
      case "package-name":
        options.overrides.packageName = value;
        break;
      case "currency-code":
        options.overrides.currencyCode = value.toUpperCase();
        break;
      case "standard-label":
        options.overrides.standardLabel = value;
        break;
      case "express-label":
        options.overrides.expressLabel = value;
        break;
      case "standard-shipping-type":
        options.overrides.standardShippingType = value;
        break;
      case "express-shipping-type":
        options.overrides.expressShippingType = value;
        break;
      case "standard-amount":
        options.overrides.standardAmount = parseNumberFlag(key, value);
        break;
      case "express-amount":
        options.overrides.expressAmount = parseNumberFlag(key, value);
        break;
      case "free-shipping-threshold":
        options.overrides.freeShippingThreshold = parseNumberFlag(key, value);
        break;
      case "include-tax-in-shipping-price":
        options.overrides.includeTaxInShippingPrice = parseBooleanFlag(key, value);
        break;
      case "apply-free-shipping-to-express":
        options.overrides.applyFreeShippingToExpress = parseBooleanFlag(key, value);
        break;
      default:
        throw new Error(`Unknown flag: --${key}`);
    }
  }

  return options;
}

function resolveAnswersFromOverrides(
  overrides: Partial<ShippingAgentAnswers>,
): ShippingAgentAnswers {
  const projectDirectory = overrides.projectDirectory ?? DEFAULT_ANSWERS.projectDirectory;
  ensureSafeExampleDirectory(projectDirectory);

  const packageName =
    overrides.packageName && overrides.packageName.trim().length > 0
      ? overrides.packageName
      : derivePackageName(projectDirectory);

  const resolved: ShippingAgentAnswers = {
    projectDirectory,
    packageName,
    currencyCode: (overrides.currencyCode ?? DEFAULT_ANSWERS.currencyCode).toUpperCase(),
    standardLabel: overrides.standardLabel ?? DEFAULT_ANSWERS.standardLabel,
    expressLabel: overrides.expressLabel ?? DEFAULT_ANSWERS.expressLabel,
    standardShippingType:
      overrides.standardShippingType ?? DEFAULT_ANSWERS.standardShippingType,
    expressShippingType:
      overrides.expressShippingType ?? DEFAULT_ANSWERS.expressShippingType,
    standardAmount: overrides.standardAmount ?? DEFAULT_ANSWERS.standardAmount,
    expressAmount: overrides.expressAmount ?? DEFAULT_ANSWERS.expressAmount,
    freeShippingThreshold:
      overrides.freeShippingThreshold ?? DEFAULT_ANSWERS.freeShippingThreshold,
    includeTaxInShippingPrice:
      overrides.includeTaxInShippingPrice ??
      DEFAULT_ANSWERS.includeTaxInShippingPrice,
    applyFreeShippingToExpress:
      overrides.applyFreeShippingToExpress ??
      DEFAULT_ANSWERS.applyFreeShippingToExpress,
  };

  if (!/^[A-Za-z]{3}$/.test(resolved.currencyCode)) {
    throw new Error("Currency code must be a 3-letter ISO code.");
  }

  if (resolved.standardAmount < 0 || resolved.expressAmount < 0) {
    throw new Error("Shipping amounts cannot be negative.");
  }

  if (resolved.freeShippingThreshold < 0) {
    throw new Error("Free shipping threshold cannot be negative.");
  }

  return resolved;
}

function normalizeYesNo(rawInput: string): boolean | undefined {
  const normalized = rawInput.trim().toLowerCase();
  if (["y", "yes", "true"].includes(normalized)) {
    return true;
  }
  if (["n", "no", "false"].includes(normalized)) {
    return false;
  }
  return undefined;
}

async function promptText({
  rl,
  question,
  defaultValue,
  validate,
}: {
  rl: ReturnType<typeof createInterface>;
  question: string;
  defaultValue: string;
  validate?: (value: string) => string | null;
}): Promise<string> {
  while (true) {
    const raw = await rl.question(`${question} [${defaultValue}]: `);
    const value = raw.trim() || defaultValue;
    const validationError = validate?.(value) ?? null;
    if (!validationError) {
      return value;
    }
    console.error(validationError);
  }
}

async function promptNumber({
  rl,
  question,
  defaultValue,
  min = 0,
}: {
  rl: ReturnType<typeof createInterface>;
  question: string;
  defaultValue: number;
  min?: number;
}): Promise<number> {
  while (true) {
    const raw = await rl.question(`${question} [${defaultValue}]: `);
    const resolved = raw.trim() ? Number(raw.trim()) : defaultValue;
    if (!Number.isFinite(resolved) || Number.isNaN(resolved)) {
      console.error("Please enter a valid number.");
      continue;
    }
    if (resolved < min) {
      console.error(`Value must be greater than or equal to ${min}.`);
      continue;
    }
    return Math.round(resolved);
  }
}

async function promptBoolean({
  rl,
  question,
  defaultValue,
}: {
  rl: ReturnType<typeof createInterface>;
  question: string;
  defaultValue: boolean;
}): Promise<boolean> {
  const defaultDisplay = defaultValue ? "Y/n" : "y/N";
  while (true) {
    const raw = await rl.question(`${question} [${defaultDisplay}]: `);
    if (!raw.trim()) {
      return defaultValue;
    }
    const parsed = normalizeYesNo(raw);
    if (parsed === undefined) {
      console.error('Please answer with "y" or "n".');
      continue;
    }
    return parsed;
  }
}

function ensureSafeExampleDirectory(directory: string): void {
  if (!directory) {
    throw new Error("Project directory cannot be empty.");
  }
  if (path.isAbsolute(directory)) {
    throw new Error("Project directory must be relative to examples/.");
  }
  if (directory.split("/").some((segment) => segment === "..")) {
    throw new Error("Project directory cannot contain '..'.");
  }
}

function replaceExactOrThrow({
  content,
  searchValue,
  replacement,
  description,
}: {
  content: string;
  searchValue: string;
  replacement: string;
  description: string;
}): string {
  if (!content.includes(searchValue)) {
    throw new Error(`Failed to apply change: ${description}`);
  }
  return content.replace(searchValue, replacement);
}

function replaceRegexOrThrow({
  content,
  regex,
  replacement,
  description,
}: {
  content: string;
  regex: RegExp;
  replacement: string;
  description: string;
}): string {
  if (!regex.test(content)) {
    throw new Error(`Failed to apply change: ${description}`);
  }
  return content.replace(regex, replacement);
}

function buildShippingConfig(answers: ShippingAgentAnswers): string {
  const freeShippingMethodIds = answers.applyFreeShippingToExpress
    ? ["__shipping_standard", "__shipping_express"]
    : ["__shipping_standard"];

  return `export const shippingCalculationConfig = {
  currencyCode: ${JSON.stringify(answers.currencyCode)},
  includeTaxInShippingPrice: ${answers.includeTaxInShippingPrice},
  freeShippingThreshold: ${answers.freeShippingThreshold},
  freeShippingMethodIds: ${JSON.stringify(freeShippingMethodIds)} as const,
  methods: [
    {
      id: "__shipping_standard",
      label: ${JSON.stringify(answers.standardLabel)},
      shippingType: ${JSON.stringify(answers.standardShippingType)},
      amount: ${answers.standardAmount},
    },
    {
      id: "__shipping_express",
      label: ${JSON.stringify(answers.expressLabel)},
      shippingType: ${JSON.stringify(answers.expressShippingType)},
      amount: ${answers.expressAmount},
    },
  ] as const,
};

export function resolveShippingAmount({
  cartSubtotal,
  methodId,
}: {
  cartSubtotal: number;
  methodId: string;
}): number {
  const method = shippingCalculationConfig.methods.find(
    (candidate) => candidate.id === methodId,
  );

  if (!method) {
    return 0;
  }

  const isEligibleForFreeShipping =
    shippingCalculationConfig.freeShippingMethodIds.includes(
      method.id as (typeof shippingCalculationConfig.freeShippingMethodIds)[number],
    ) && cartSubtotal >= shippingCalculationConfig.freeShippingThreshold;

  if (isEligibleForFreeShipping) {
    return 0;
  }

  return method.amount;
}

export function resolveShippingType(methodId: string): string {
  const method = shippingCalculationConfig.methods.find(
    (candidate) => candidate.id === methodId,
  );
  return method?.shippingType ?? "standard";
}

export function resolveShippingPriceBreakdown(totalAmount: number) {
  return {
    total: totalAmount,
    base: totalAmount,
    tax: 0,
    fees: 0,
    discount: 0,
  };
}
`;
}

function buildUseShippingMethodTemplate(): string {
  return `import { getACart, ResponseCurrency } from "@epcc-sdk/sdks-shopper";
import { formatCurrency } from "src/lib/format-currency";
import {
  resolveShippingAmount,
  shippingCalculationConfig,
} from "src/lib/shipping/shipping-config";

export type ShippingMethod = {
  label: string;
  value: string;
  amount: number;
  formatted: string;
};

function resolveCartSubtotal(cart: Awaited<ReturnType<typeof getACart>>["data"]): number {
  const cartItems = cart?.included?.items ?? [];

  const totalFromItems = cartItems.reduce((acc: number, item: any) => {
    const itemOriginalPrice =
      item?.productDetail?.meta?.original_display_price?.without_tax?.amount ??
      item?.productDetail?.meta?.display_price?.without_tax?.amount ??
      0;
    const itemQuantity = item?.quantity ?? 1;
    return acc + itemOriginalPrice * itemQuantity;
  }, 0);

  if (totalFromItems > 0) {
    return totalFromItems;
  }

  return cart?.data?.meta?.display_price?.without_tax?.amount ?? 0;
}

export const staticDeliveryMethods: ShippingMethod[] =
  shippingCalculationConfig.methods.map((method) => ({
    label: method.label,
    value: method.id,
    amount: method.amount,
    formatted:
      method.amount === 0
        ? "Free"
        : formatCurrency(method.amount, {
            code: shippingCalculationConfig.currencyCode,
            decimal_places: 2,
          }),
  }));

export function getShippingMethods(
  cart: Awaited<ReturnType<typeof getACart>>["data"],
  storeCurrency?: ResponseCurrency,
): ShippingMethod[] {
  const cartSubtotal = resolveCartSubtotal(cart);
  const fallbackCurrency = {
    code: shippingCalculationConfig.currencyCode,
    decimal_places: 2,
  };

  return shippingCalculationConfig.methods.map((method) => {
    const amount = resolveShippingAmount({
      cartSubtotal,
      methodId: method.id,
    });

    return {
      label: method.label,
      value: method.id,
      amount,
      formatted:
        amount === 0
          ? "Free"
          : formatCurrency(amount, storeCurrency ?? fallbackCurrency),
    };
  });
}
`;
}

function buildSummaryMarkdown(answers: ShippingAgentAnswers): string {
  return `# Shipping Groups Agent Configuration

This example was generated by \`scripts/create-shipping-groups-example-agent.ts\`.

## Selected shipping behavior

- Currency: \`${answers.currencyCode}\`
- Standard method label: \`${answers.standardLabel}\`
- Express method label: \`${answers.expressLabel}\`
- Standard shipping type: \`${answers.standardShippingType}\`
- Express shipping type: \`${answers.expressShippingType}\`
- Standard amount (minor units): \`${answers.standardAmount}\`
- Express amount (minor units): \`${answers.expressAmount}\`
- Free shipping threshold (minor units): \`${answers.freeShippingThreshold}\`
- Include tax in shipping price: \`${answers.includeTaxInShippingPrice}\`
- Free shipping also applies to express: \`${answers.applyFreeShippingToExpress}\`

## What the generator changed

1. Added \`src/lib/shipping/shipping-config.ts\` for shipping rules.
2. Replaced checkout shipping method resolver in \`useShippingMethod.tsx\`.
3. Updated checkout server action to:
   - create a cart shipping group
   - assign cart items to that shipping group
   - remove demo custom shipping-item behavior
4. Updated confirmation and delivery UI copy to reflect shipping-group flow.

## API reference

- https://developer.elasticpath.com/docs/ship-groups/shipping-groups/shipping-groups-api/create-cart-shipping-group
`;
}

async function patchActionsFile(targetDirectory: string): Promise<void> {
  const actionsPath = path.join(
    targetDirectory,
    "src/app/[lang]/(checkout)/checkout/actions.ts",
  );
  let content = await fs.readFile(actionsPath, "utf8");

  content = replaceExactOrThrow({
    content,
    searchValue: "  manageCarts,\n",
    replacement: "  createShippingGroup,\n  updateACartItem,\n",
    description: "replace manageCarts import",
  });

  content = replaceExactOrThrow({
    content,
    searchValue:
      'import { createCookieFromGenerateTokenResponse } from "src/lib/create-cookie-from-generate-token-response";\n',
    replacement:
      'import { createCookieFromGenerateTokenResponse } from "src/lib/create-cookie-from-generate-token-response";\nimport {\n  resolveShippingPriceBreakdown,\n  resolveShippingType,\n  shippingCalculationConfig,\n} from "src/lib/shipping/shipping-config";\n',
    description: "add shipping config imports",
  });

  const helperBlock = `const PASSWORD_PROFILE_ID = process.env.NEXT_PUBLIC_PASSWORD_PROFILE_ID!;

async function attachShippingGroupToCartItems({
  client,
  cartId,
  shippingMethod,
  shippingAmount,
  shippingAddress,
  lang,
  currencyCode,
}: {
  client: ReturnType<typeof createElasticPathClient>;
  cartId: string;
  shippingMethod: string;
  shippingAmount: number;
  shippingAddress: ShippingAddress;
  lang: string;
  currencyCode?: string;
}) {
  const cartResponse = await getACart({
    client,
    path: {
      cartID: cartId,
    },
    query: {
      include: ["items"],
    },
    headers: {
      "Accept-Language": lang,
      "X-Moltin-Currency": currencyCode,
    },
  });

  const cartItems =
    cartResponse.data?.included?.items?.filter(
      (item) => item.type === "cart_item" && item.id,
    ) ?? [];

  if (!cartItems.length) {
    return;
  }

  const createShippingGroupResponse = await createShippingGroup({
    client,
    path: {
      cartID: cartId,
    },
    body: {
      data: {
        type: "shipping_group",
        shipping_type: resolveShippingType(shippingMethod),
        shipping_price: resolveShippingPriceBreakdown(shippingAmount),
        includes_tax: shippingCalculationConfig.includeTaxInShippingPrice,
        address: shippingAddress,
      },
    },
    headers: {
      "Accept-Language": lang,
      "X-Moltin-Currency": currencyCode,
    },
  });

  const shippingGroupId = createShippingGroupResponse.data?.id;

  if (!shippingGroupId) {
    console.error(JSON.stringify(createShippingGroupResponse.error));
    throw new Error("Failed to create shipping group");
  }

  await Promise.all(
    cartItems.map((item) => {
      return updateACartItem({
        client,
        path: {
          cartID: cartId,
          cartitemID: item.id!,
        },
        body: {
          data: {
            type: "cart_item",
            id: item.id,
            quantity: item.quantity ?? 1,
            shipping_group_id: shippingGroupId,
          },
        },
        headers: {
          "Accept-Language": lang,
          "X-Moltin-Currency": currencyCode,
        },
      });
    }),
  );
}
`;

  content = replaceExactOrThrow({
    content,
    searchValue:
      "const PASSWORD_PROFILE_ID = process.env.NEXT_PUBLIC_PASSWORD_PROFILE_ID!;\n",
    replacement: helperBlock,
    description: "insert shipping group helper",
  });

  content = replaceRegexOrThrow({
    content,
    regex:
      /\/\*\*\n\s+\* The handling of shipping options is not production ready\.[\s\S]*?throw new Error\("Failed to add shipping to cart"\);\n\s+}\n/,
    replacement: `const selectedShippingMethod = shippingMethods?.find(
      (method) => method.value === shippingMethod,
    );

    const shippingAmount = selectedShippingMethod?.amount ?? 0;

    const cartId = await getCartCookieServer();

    if (selectedShippingMethod?.value) {
      await attachShippingGroupToCartItems({
        client,
        cartId,
        shippingMethod: selectedShippingMethod.value,
        shippingAmount,
        shippingAddress: checkoutProps.shippingAddress as ShippingAddress,
        lang,
        currencyCode,
      });
    }
`,
    description: "replace shipping custom-item flow",
  });

  content = replaceExactOrThrow({
    content,
    searchValue: "      cart: cartInclShippingResponse.data?.data,\n",
    replacement: `      cart:
        (cartResponse.data?.included?.items as NonNullable<CartsResponse["data"]>) ??
        [],
`,
    description: "return checkout items instead of custom shipping item payload",
  });

  await fs.writeFile(actionsPath, content, "utf8");
}

async function patchDeliveryFormFile(targetDirectory: string): Promise<void> {
  const deliveryFormPath = path.join(
    targetDirectory,
    "src/app/[lang]/(checkout)/checkout/DeliveryForm.tsx",
  );
  let content = await fs.readFile(deliveryFormPath, "utf8");

  content = replaceExactOrThrow({
    content,
    searchValue: "        <AlertTitle>Delivery is using fixed rates!</AlertTitle>\n",
    replacement:
      "        <AlertTitle>Delivery creates shipping groups at checkout</AlertTitle>\n",
    description: "update delivery banner title",
  });

  content = replaceExactOrThrow({
    content,
    searchValue: `          <p>
            Delivery is fixed rate data for testing. You can replace this with a
            3rd party service.
          </p>
`,
    replacement: `          <p>
            Delivery rates in this example are calculated in code and then synced
            to Elastic Path shipping groups. Replace this logic with your carrier
            integration as needed.
          </p>
`,
    description: "update delivery banner body",
  });

  await fs.writeFile(deliveryFormPath, content, "utf8");
}

async function patchConfirmationSidebarFile(targetDirectory: string): Promise<void> {
  const confirmationSidebarPath = path.join(
    targetDirectory,
    "src/app/[lang]/(checkout)/checkout/ConfirmationSidebar.tsx",
  );
  let content = await fs.readFile(confirmationSidebarPath, "utf8");

  content = replaceExactOrThrow({
    content,
    searchValue: `  const shippingMethodCustomItem = groupedItems.custom.find(
    (item) => item.sku?.startsWith("__shipping_"),
  );
`,
    replacement:
      "  const shippingTotal = order.meta?.display_price?.shipping?.formatted;\n",
    description: "replace custom shipping item lookup",
  });

  content = replaceExactOrThrow({
    content,
    searchValue: `          {shippingMethodCustomItem && (
            <div className="flex justify-between items-baseline self-stretch">
              <span className="text-sm">Shipping</span>
              <span className="font-medium">
                {
                  shippingMethodCustomItem.meta?.display_price?.with_tax?.value
                    ?.formatted
                }
              </span>
            </div>
          )}
`,
    replacement: `          {shippingTotal && (
            <div className="flex justify-between items-baseline self-stretch">
              <span className="text-sm">Shipping</span>
              <span className="font-medium">{shippingTotal}</span>
            </div>
          )}
`,
    description: "render shipping total from order metadata",
  });

  await fs.writeFile(confirmationSidebarPath, content, "utf8");
}

async function scaffoldShippingExample(
  workspaceRoot: string,
  answers: ShippingAgentAnswers,
  rl: ReturnType<typeof createInterface>,
): Promise<void> {
  const sourceDirectory = path.join(workspaceRoot, "examples", "core");
  const targetDirectory = path.join(
    workspaceRoot,
    "examples",
    answers.projectDirectory,
  );
  const examplesRoot = path.join(workspaceRoot, "examples");
  const resolvedTarget = path.resolve(targetDirectory);
  const resolvedExamplesRoot = path.resolve(examplesRoot);

  if (!resolvedTarget.startsWith(`${resolvedExamplesRoot}${path.sep}`)) {
    throw new Error("Target directory must live under examples/.");
  }

  if (!(await fs.pathExists(sourceDirectory))) {
    throw new Error(`Base example not found at ${sourceDirectory}`);
  }

  const targetExists = await fs.pathExists(targetDirectory);
  if (targetExists) {
    const shouldOverwrite = await promptBoolean({
      rl,
      question: `Directory examples/${answers.projectDirectory} exists. Overwrite it?`,
      defaultValue: false,
    });
    if (!shouldOverwrite) {
      throw new Error("Aborted because target directory already exists.");
    }
    await fs.remove(targetDirectory);
  }

  await fs.copy(sourceDirectory, targetDirectory, {
    overwrite: true,
    errorOnExist: false,
  });

  const packageJsonPath = path.join(targetDirectory, "package.json");
  const packageJson = await fs.readJson(packageJsonPath);
  packageJson.name = answers.packageName;
  await fs.writeJson(packageJsonPath, packageJson, { spaces: 2 });

  const shippingConfigPath = path.join(
    targetDirectory,
    "src/lib/shipping/shipping-config.ts",
  );
  await fs.ensureDir(path.dirname(shippingConfigPath));
  await fs.writeFile(shippingConfigPath, buildShippingConfig(answers), "utf8");

  const useShippingMethodPath = path.join(
    targetDirectory,
    "src/app/[lang]/(checkout)/checkout/useShippingMethod.tsx",
  );
  await fs.writeFile(
    useShippingMethodPath,
    buildUseShippingMethodTemplate(),
    "utf8",
  );

  await patchActionsFile(targetDirectory);
  await patchDeliveryFormFile(targetDirectory);
  await patchConfirmationSidebarFile(targetDirectory);

  const summaryPath = path.join(targetDirectory, "SHIPPING_GROUPS_AGENT.md");
  await fs.writeFile(summaryPath, buildSummaryMarkdown(answers), "utf8");
}

async function collectAnswers(
  rl: ReturnType<typeof createInterface>,
  overrides: Partial<ShippingAgentAnswers>,
): Promise<ShippingAgentAnswers> {
  const defaults = resolveAnswersFromOverrides(overrides);

  const projectDirectory = await promptText({
    rl,
    question: "New example directory under examples/",
    defaultValue: defaults.projectDirectory,
    validate: (value) => {
      try {
        ensureSafeExampleDirectory(value);
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : "Invalid directory";
      }
    },
  });

  const packageName = await promptText({
    rl,
    question: "Package name for the generated project",
    defaultValue: defaults.packageName,
  });

  const currencyCode = await promptText({
    rl,
    question: "Currency code for shipping display values",
    defaultValue: defaults.currencyCode,
    validate: (value) => {
      if (!/^[A-Za-z]{3}$/.test(value)) {
        return "Currency code must be a 3-letter ISO code.";
      }
      return null;
    },
  });

  const standardLabel = await promptText({
    rl,
    question: "Standard shipping label",
    defaultValue: defaults.standardLabel,
  });
  const expressLabel = await promptText({
    rl,
    question: "Express shipping label",
    defaultValue: defaults.expressLabel,
  });
  const standardShippingType = await promptText({
    rl,
    question: "Shipping group type for standard method",
    defaultValue: defaults.standardShippingType,
  });
  const expressShippingType = await promptText({
    rl,
    question: "Shipping group type for express method",
    defaultValue: defaults.expressShippingType,
  });

  const standardAmount = await promptNumber({
    rl,
    question: "Standard amount in minor units (e.g. 500 = $5.00)",
    defaultValue: defaults.standardAmount,
  });
  const expressAmount = await promptNumber({
    rl,
    question: "Express amount in minor units",
    defaultValue: defaults.expressAmount,
  });
  const freeShippingThreshold = await promptNumber({
    rl,
    question: "Free-shipping threshold in minor units",
    defaultValue: defaults.freeShippingThreshold,
  });

  const includeTaxInShippingPrice = await promptBoolean({
    rl,
    question: "Should shipping prices be marked as tax-inclusive?",
    defaultValue: defaults.includeTaxInShippingPrice,
  });
  const applyFreeShippingToExpress = await promptBoolean({
    rl,
    question: "Should free shipping threshold also apply to express shipping?",
    defaultValue: defaults.applyFreeShippingToExpress,
  });

  return resolveAnswersFromOverrides({
    projectDirectory,
    packageName,
    currencyCode,
    standardLabel,
    expressLabel,
    standardShippingType,
    expressShippingType,
    standardAmount,
    expressAmount,
    freeShippingThreshold,
    includeTaxInShippingPrice,
    applyFreeShippingToExpress,
  });
}

async function main() {
  const rl = createInterface({ input, output });

  try {
    const cliOptions = parseCliOptions(process.argv.slice(2));

    console.log(
      "Shipping Groups Example Agent\nThis wizard scaffolds a new example from examples/core and wires shipping groups into checkout.\n",
    );

    const answers = cliOptions.nonInteractive
      ? resolveAnswersFromOverrides(cliOptions.overrides)
      : await collectAnswers(rl, cliOptions.overrides);
    const workspaceRoot = path.resolve(__dirname, "..");

    await scaffoldShippingExample(workspaceRoot, answers, rl);

    console.log("\nShipping groups example generated successfully.\n");
    console.log(`Project location: examples/${answers.projectDirectory}`);
    console.log("\nNext steps:");
    console.log(`  cd examples/${answers.projectDirectory}`);
    console.log("  pnpm install");
    console.log("  pnpm dev");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown scaffolding error";
    console.error(`\nFailed to generate shipping groups example: ${message}`);
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

void main();
