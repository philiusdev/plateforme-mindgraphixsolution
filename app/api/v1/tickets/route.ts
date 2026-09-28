import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSite } from "@/lib/site-auth";
const schema=z.object({requester_name:z.string().trim().min(2).max(120),requester_email:z.string().email(),category:z.string().trim().min(2).max(40),subject:z.string().trim().min(3).max(180),message:z.string().trim().min(10).max(5000)});
export async function POST(request:Request){const auth=await authenticateSite(request);if("error"in auth)return NextResponse.json({error:auth.error},{status:auth.status});const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Données invalides"},{status:400});const {data,error}=await auth.supabase.from("tickets").insert({...parsed.data,site_id:auth.siteId,status:"ouvert"}).select("id").single();if(error)return NextResponse.json({error:"Demande non enregistrée"},{status:503});return NextResponse.json({id:data.id},{status:201});}
