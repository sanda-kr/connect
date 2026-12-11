export type TaxMode="business-example"|"no-withholding";
export function monthDays(month:string):string[];
export function bookingBars<T extends {id:string;checkin:string;checkout:string}>(bookings:T[],days:string[]):Array<T&{start:number;length:number;lane:number}>;
export function estimateWithholding(gross:number,mode:TaxMode):{gross:number;incomeTax:number;localTax:number;totalTax:number;net:number};
