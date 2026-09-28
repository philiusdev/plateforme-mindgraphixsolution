import { NextResponse } from "next/server";
import { authenticateSite } from "@/lib/site-auth";
export async function GET(request:Request){const auth=await authenticateSite(request);if("error"in auth)return NextResponse.json({error:auth.error},{status:auth.status});const {data:site}=await auth.supabase.from("sites").select("id,name,client_id").eq("id",auth.siteId).maybeSingle();if(!site)return NextResponse.json({error:"Site introuvable"},{status:404});return NextResponse.json({site_name:site.name,subscription:null,unpaid_invoices:[],domain:null,portal_url:null});}
