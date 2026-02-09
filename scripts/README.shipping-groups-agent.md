# Shipping Groups Example Agent

Use this agent to scaffold a new example from `examples/core` and wire it to Elastic Path cart shipping groups.

## Run

From the repository root:

```bash
pnpm scaffold:shipping-groups-agent
```

The script prompts for:

- target example directory under `examples/`
- package name
- currency code
- shipping method labels and shipping types
- standard and express shipping amounts (minor units)
- free-shipping threshold
- tax-inclusive shipping flag
- whether free shipping applies to express

For CI/testing automation you can also run non-interactively:

```bash
pnpm scaffold:shipping-groups-agent --non-interactive --project-directory=shipping-groups
```

## What it generates

The generated example includes:

- `src/lib/shipping/shipping-config.ts` for shipping rule configuration
- checkout updates that create a cart shipping group via:
  - `createShippingGroup`
  - `updateACartItem` with `shipping_group_id`
- checkout confirmation updates that read shipping totals from order metadata
- `SHIPPING_GROUPS_AGENT.md` with a summary of chosen shipping behavior

## API reference

Shipping group creation endpoint:

- https://developer.elasticpath.com/docs/ship-groups/shipping-groups/shipping-groups-api/create-cart-shipping-group
