// The shortest use of PayOnce, for the first card on the landing page.
// packages/payonce/test/snippets.test.ts runs it twice with the same key and sees one payment.

// #region shown
import { createPayOnce } from "payonce";
// #endregion

export async function payShort(options, to) {
  // #region shown
  const payonce = createPayOnce(options);
  await payonce.resume();
  const payment = { key: "payroll-12:emp-23", to, asset: "native", amount: "25" };
  const { state } = await payonce.pay(payment);
  // #endregion
  return state;
}
