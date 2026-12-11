import test from "node:test";
import assert from "node:assert/strict";
import {monthDays,bookingBars,estimateWithholding} from "../src/lib/pms-domain.mjs";
test("month validation",()=>{assert.equal(monthDays("2028-02").length,29);assert.throws(()=>monthDays("2026-13"),RangeError)});
test("checkout-exclusive bars and overlap lanes",()=>{const bars=bookingBars([{id:"a",checkin:"2026-11-29",checkout:"2026-12-03"},{id:"b",checkin:"2026-12-02",checkout:"2026-12-04"}],monthDays("2026-12"));assert.equal(bars[0].length,2);assert.equal(bars[1].lane,1)});
test("illustrative tax, no withholding, invalid input",()=>{assert.equal(estimateWithholding(100000,"business-example").net,96700);assert.equal(estimateWithholding(50000,"business-example").net,48350);assert.equal(estimateWithholding(100000,"no-withholding").net,100000);for(const n of [-1,1.5,NaN,Infinity,1000000001])assert.throws(()=>estimateWithholding(n,"business-example"),RangeError)});
