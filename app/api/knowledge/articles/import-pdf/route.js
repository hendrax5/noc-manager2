import { NextResponse } from 'next/server';
import { resolveApiActor } from '@/lib/auth/requestAuth';

export async function POST(req) {
  try {
    const auth = await resolveApiActor(req, { scope: 'knowledge:write' });
    if (!auth.ok) return auth.response;

    const formData = await req.formData();
    const file = formData.get('file');

    if (!file) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const pdfParse = require('pdf-parse/lib/pdf-parse.js');
    const pdfData = await pdfParse(buffer);

    return NextResponse.json({ text: pdfData.text });
  } catch (error) {
    console.error('PDF Parse error:', error);
    return NextResponse.json({ error: error.message || 'Unknown PDF error', stack: error.stack }, { status: 500 });
  }
}
