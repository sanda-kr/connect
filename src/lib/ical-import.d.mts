export function allowedCalendarUrl(raw:string,channel:string):string;
export function readLimited(stream:ReadableStream<Uint8Array>|null,max:number):Promise<string>;
export function parseCalendar(text:string,parser:(text:string)=>unknown):Array<{uid:string;checkin:string;checkout:string}>;
