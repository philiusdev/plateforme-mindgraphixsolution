import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSite } from "@/lib/site-auth";
const schema=z.object({template_version:z.string().max(30),meta:z.record(z.string(),z.unknown()).optional()});
export async function POST(request:Request){const auth=await authenticateSite(request);if("error"in auth)return NextResponse.json({error:auth.error},{status:auth.status});const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Données invalides"},{status:400});const {error}=await auth.supabase.from("sites").update({template_version:parsed.data.template_version,last_seen_at:new Date().toISOString(),health_status:"en_ligne"}).eq("id",auth.siteId);if(error)return NextResponse.json({error:"Signal non enregistré"},{status:503});return NextResponse.json({ok:true});}
