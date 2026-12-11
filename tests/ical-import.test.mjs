import test from "node:test";
import assert from "node:assert/strict";
import ical from "node-ical";
import {allowedCalendarUrl,parseCalendar,readLimited} from "../src/lib/ical-import.mjs";
test("approved URL host and path; reject lookalikes, IP and credentials",()=>{
 assert.equal(allowedCalendarUrl("https://www.airbnb.com/calendar/ical/123.ics?s=sample","airbnb"),"https://www.airbnb.com/calendar/ical/123.ics?s=sample");
 for(const s of ["http://www.airbnb.com/calendar/ical/123.ics","https://www.airbnb.com.evil.test/calendar/ical/123.ics","https://169.254.169.254/","https://www.airbnb.com:444/calendar/ical/123.ics","https://x@www.airbnb.com/calendar/ical/123.ics","https://www.airbnb.com/redirect","https://www.airbnb.com/calendar/ical/123.ics#private"])assert.throws(()=>allowedCalendarUrl(s,"airbnb"));
 assert.throws(()=>allowedCalendarUrl("https://www.airbnb.com/calendar/ical/123.ics","booking"));
});
const sample="BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//EN\r\nBEGIN:VEVENT\r\nUID:test-1\r\nDTSTART;VALUE=DATE:20270101\r\nDTEND;VALUE=DATE:20270103\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:blocked\r\nDTSTART;VALUE=DATE:20270104\r\nDTEND;VALUE=DATE:20270106\r\nSUMMARY:Not available\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
test("date-only import preserves checkout-exclusive calendar and removes blocked event",()=>assert.deepEqual(parseCalendar(sample,ical.sync.parseICS),[{uid:"test-1",checkin:"2027-01-01",checkout:"2027-01-03"}]));
test("recurrence and malformed calendars are rejected",()=>{assert.throws(()=>parseCalendar(sample.replace("SUMMARY:Reserved","RRULE:FREQ=DAILY\r\nSUMMARY:Reserved"),ical.sync.parseICS));assert.throws(()=>parseCalendar("hello",ical.sync.parseICS))});
test("bounded streams",async()=>{assert.equal(await readLimited(new Response("abc").body,3),"abc");await assert.rejects(()=>readLimited(new Response("abcd").body,3))});
