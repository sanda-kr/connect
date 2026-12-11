import type {Metadata} from "next";
import { BRAND } from "@/lib/brand";
import Workspace from "./workspace";
export const metadata:Metadata={title:BRAND.name+" | 숙소 운영 미리보기",robots:{index:false,follow:false}};
export default function PreviewPage(){return <Workspace/>}
