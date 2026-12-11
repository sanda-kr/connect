import type {Metadata} from "next";
import Workspace from "./workspace";
export const metadata:Metadata={title:"Connect | 숙소 운영 미리보기",robots:{index:false,follow:false}};
export default function PreviewPage(){return <Workspace/>}
