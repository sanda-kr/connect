export function feedAAD(workspace:string,property:string,channel:string):string;
export function encryptFeed(raw:string,secret:string,aad:string):string;
export function decryptFeed(value:string,secret:string,aad:string):string;
