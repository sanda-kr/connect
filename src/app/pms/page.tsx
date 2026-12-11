import type {Metadata} from "next";
import PMS from "./pms";
export const metadata:Metadata={title:"Connect | 호스트 워크스페이스",robots:{index:false,follow:false}};
export default function Page(){return <PMS/>}
