import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {encryptFeed,decryptFeed,feedAAD} from "../src/lib/feed-crypto.mjs";
test("authenticated encryption, unique IV, tenant binding, tamper detection",()=>{const key=randomBytes(32).toString("base64"),a=feedAAD("w","p","airbnb"),url="https://www.airbnb.com/calendar/ical/123.ics?s=secret",x=encryptFeed(url,key,a);assert.equal(decryptFeed(x,key,a),url);assert.notEqual(encryptFeed(url,key,a),x);assert.ok(!x.includes("secret"));assert.throws(()=>decryptFeed(x,key,feedAAD("other","p","airbnb")));assert.throws(()=>decryptFeed(x,randomBytes(32).toString("base64"),a));const [iv,tag,body]=x.split(".");assert.throws(()=>decryptFeed([iv,tag,Buffer.from("tamper").toString("base64url")].join("."),key,a));assert.throws(()=>encryptFeed(url,"bad",a))});
