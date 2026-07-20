# Implementation Plan — Typography Overhaul & Real-Time Data

This plan outlines the system-wide redesign of the typography to make it more subtle ("shuttle"), integrating the brand colors (Navy Blue and Vibrant Orange), and finalizing the real-time data for the overview cards in Customer/Vendor masters.

## Proposed Changes

### 1. Global Typography & Color Softening
To address the "eye-stretching" colors and heavily weighted fonts across the entire system, we will apply a global replacement script across all `.tsx` files in `src/app/`:
- **Font Weights**:
  - `font-black` (900) → `font-bold` (700)
  - `font-extrabold` (800) → `font-semibold` (600)
- **Text Colors** (Softer contrasts):
  - `text-slate-850` → `text-slate-700`
  - `text-slate-900` → `text-slate-800`
  - `dark:text-white` → `dark:text-slate-100`

### 2. Real-Time Data for Cards
In both **Customer** (`customers/page.tsx`) and **Vendor** (`purchases/vendors/page.tsx`) master pages:
- **Income/Expense Charts**: Remove the fallback logic (`if (!hasValues) { return mock_data }`). If the customer has 0 payments in the last 6 months, the chart will accurately display 0 for all months.
- **Activity Timeline**: Remove the fallback mock activities. If there are no activities, it will show an empty state or nothing, avoiding artificial data.
- **Receivables / Payables & Unused Credits**: Ensure the UI prominently displays the real-time calculated values from `getCustomerReceivables` and `getCustomerUnusedCredits` without hardcoded fallbacks.

### 3. Logo Color Integration
- Audit primary buttons and highlights to ensure they use `--color-primary` (Navy Blue) and `--color-secondary` (Vibrant Orange) rather than default generic emerald or blue colors, matching the logo aesthetics seamlessly.
- Ensure the Nunito font scales correctly with the new `font-bold` and `font-semibold` weights.

## User Review Required

> [!WARNING]
> This typography change is a **global search and replace** that will touch almost every UI component in the platform to soften the aesthetics. 
> 
> Also, removing the mock data from the charts means that if a customer has no real transaction history, their chart and timeline will be completely blank/flat.
> 
> Please review and approve if you are ready to proceed with these global visual changes and the strict real-time data enforcement.

## Verification Plan
1. Run the global replacement script on `src/app/**/*.tsx`.
2. Remove the mock chart fallback blocks in `customers/page.tsx` and `vendors/page.tsx`.
3. Re-build the Next.js application (`npm run build`).
4. Visually inspect the Customer/Vendor pages and verify the fonts are softer, colors are more subtle, and charts reflect real 0-value states when no data is present.
