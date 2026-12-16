/**
 * Amounts sent to areeba carry exactly the currency's ISO 4217 minor units:
 * areeba refuses "1.00" in Jordanian dinars ("not supported by the supplied
 * currency JOD"), which takes three decimals.
 */

const THREE_DECIMALS = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);
const NO_DECIMALS = new Set(["CLP", "ISK", "JPY", "KRW", "UGX", "VND", "XAF", "XOF"]);

export function minorUnits(currency: string) {
  const code = currency.toUpperCase();
  if (THREE_DECIMALS.has(code)) return 3;
  if (NO_DECIMALS.has(code)) return 0;
  return 2;
}

export function formatAreebaAmount(amount: number, currency: string) {
  return amount.toFixed(minorUnits(currency));
}
