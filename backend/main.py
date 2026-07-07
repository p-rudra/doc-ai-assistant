import os
import math
import json
import chromadb
from fastapi import FastAPI, UploadFile,File,HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from pypdf import PdfReader
from google import genai
from dotenv import load_dotenv


load_dotenv()

app = FastAPI(title = 'Document-Based AI Assistant')

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials = True,
    allow_methods = ["*"],
    allow_headers = ["*"],
)

api_key = os.getenv("GEMINI_API_KEY")


if not api_key:
    raise ValueError("GEMINI_API_KEY environment variable is missing!")

client = genai.Client(api_key = api_key)

chroma_client = chromadb.PersistentClient(path="./chroma_db")

class ChatRequest(BaseModel):
    message: str


def chunk_text(text, chunk_size=1000, chunk_overlap=200):
    chunks = []
    start = 0
    chunk_count = 0
    text_len = len(text)

    while start < text_len:
        end = min(start + chunk_size, text_len)
        chunk_content = text[start:end]

        chunk_count += 1

        chunks.append({
            "id": f"chunk_{chunk_count}",
            "text": chunk_content,
            "pageNumber": math.floor(start / 3000) + 1
        })
        
        step = chunk_size - chunk_overlap
        start += step

    return chunks


def retrieve_relevant_chunks(query,chunks,top_k=3):

    query_words = query.lower().split()

    scored_chunks = []

    for chunk in chunks:
        score = 0
        chunk_text_lower = chunk["text"].lower()

        for word in query_words:
            if word in chunk_text_lower:
                score+=1

        if score > 0:
            scored_chunks.append((score,chunk))

    scored_chunks.sort(key = lambda x:x[0],reverse=True)

    return [item[1] for item in scored_chunks[:top_k]]

@app.post("/api/upload")
async def upload_document(file:UploadFile = File(...)):
    try:
        content_type = file.content_type
        extracted_text = ""

        if content_type == "application/pdf":
            reader = PdfReader(file.file)

            for page in reader.pages:
                text = page.extract_text()

                if text:
                    extracted_text += text + "\n"
        elif content_type in ['text/plain','text/csv']:
            file_bytes = await file.read()
            extracted_text = file_bytes.decode("utf-8")

        else:
            raise HTTPException(status_code = 400,detail = 'Unsupported file format. Please upload a PDF or TXT file.')

        if not extracted_text.strip():
            raise HTTPException(status_code = 400,detail = 'The uploaded document contains no readable text.')
        
        processed_chunks = chunk_text(extracted_text,chunk_size=1000,chunk_overlap=200)

        try:
            chroma_client.delete_collection(name="document_collection")
        except Exception:
            pass
        collection = chroma_client.create_collection(name="document_collection")

        batch_size = 100
        chunk_texts = [c["text"] for c in processed_chunks]
        embeddings = []
        for i in range(0, len(chunk_texts), batch_size):
            batch = chunk_texts[i:i+batch_size]
            response = client.models.embed_content(
                model="gemini-embedding-2",
                contents=batch
            )
            embeddings.extend([e.values for e in response.embeddings])

        collection.add(
            ids=[c["id"] for c in processed_chunks],
            embeddings=embeddings,
            documents=chunk_texts,
            metadatas=[{"pageNumber": c["pageNumber"]} for c in processed_chunks]
        )

        return {
            "message":"Document processed successfully",
            "totalChunks":len(processed_chunks)
        }

    except Exception as e:
        raise HTTPException(status_code = 500,detail = f"Error processing file:{str(e)}")


@app.post('/api/chat')
async def chat_interaction(payload:ChatRequest):
    query = payload.message

    async def event_generator():
        try:
            collection = chroma_client.get_or_create_collection(name="document_collection")
            doc_count = collection.count()
        except Exception as e:
            yield "data: " + json.dumps({'type': 'error', 'error': f"ChromaDB connection error: {str(e)}"}) + "\n\n"
            return

        if doc_count == 0:
            yield "data: " + json.dumps({'type': 'content', 'text': 'No document has been uploaded or indexed yet. Please upload a file first.'}) + "\n\n"
            yield "data: " + json.dumps({'type': 'sources', 'sources': []}) + "\n\n"
            return
            
        try:
            query_response = client.models.embed_content(
                model="gemini-embedding-2",
                contents=query
            )
            query_embedding = query_response.embeddings[0].values
            
            results = collection.query(
                query_embeddings=[query_embedding],
                n_results=3
            )
            
            matched_chunks = []
            if results and results["documents"] and results["documents"][0]:
                for i in range(len(results["documents"][0])):
                    matched_chunks.append({
                        "id": results["ids"][0][i],
                        "text": results["documents"][0][i],
                        "pageNumber": results["metadatas"][0][i]["pageNumber"]
                    })
        except Exception as e:
            yield "data: " + json.dumps({'type': 'error', 'error': f"Embedding/Retrieval error: {str(e)}"}) + "\n\n"
            return

        if not matched_chunks:
            yield "data: " + json.dumps({'type': 'content', 'text': "I couldn't find any relevant context in the uploaded document to answer that question."}) + "\n\n"
            yield "data: " + json.dumps({'type': 'sources', 'sources': []}) + "\n\n"
            return

        context_str = "\n\n".join([
            f"[Source ID: {c['id']}, Page: {c['pageNumber']}]: {c['text']}" 
            for c in matched_chunks
        ])

        system_prompt = f"""
You are an advanced Document AI Assistant. Your task is to answer user inquiries using only the text blocks provided below. 

Context Blocks:
{context_str}

User Question: {query}

Instructions:
- Base your answers strictly on the context provided above.
- If the context doesn't contain the answer, explicitly state: "I cannot find the answer within the document content."
- Whenever you present a fact extracted from a specific block, insert its source identifier inline (e.g., [Source ID: chunk_1]).
"""

        try:
            response = client.models.generate_content_stream(
                model='gemini-2.5-flash',
                contents=system_prompt,
            )
            for chunk in response:
                if chunk.text:
                    yield "data: " + json.dumps({'type': 'content', 'text': chunk.text}) + "\n\n"
            
            yield "data: " + json.dumps({'type': 'sources', 'sources': matched_chunks}) + "\n\n"
        except Exception as e:
            yield "data: " + json.dumps({'type': 'error', 'error': str(e)}) + "\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.get("/api/check")

def health_check():

    return {
        "message":"Server is up and running"
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=5000, reload=True)
    
            

    
