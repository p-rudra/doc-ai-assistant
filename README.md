
---

## 🛠️ Tech Stack

### Frontend
*   **Framework:** React 19 (built with Vite for high-performance HMR)
*   **Styling:** Custom Vanilla CSS featuring glassmorphism, responsive grids, and interactive transitions.
*   **Icons:** Lucide React
*   **Communication:** Server-Sent Events (SSE) for real-time text streaming from the AI engine.

### Backend
*   **Framework:** FastAPI (Python) - Async, high-performance web framework.
*   **Server:** Uvicorn (ASGI web server)
*   **Vector DB:** ChromaDB (for local, high-performance semantic search storage).
*   **AI Integration:** Google GenAI SDK (`google-genai` library) utilizing `gemini-2.5-flash` (for synthesis) and `gemini-embedding-2` (for vector embeddings).
*   **PDF Extraction:** PyPDF (`PdfReader` for extracting layout-aware text).
*   **Data Validation:** Pydantic

---

## 🧠 How Chunking & Retrieval Works

The application operates as a Retrieval-Augmented Generation (RAG) system powered by a local vector database. The pipeline is split into three main phases: Ingestion, Retrieval, and Generation.

### 1. Ingestion & Chunking
When a document is uploaded via `/api/upload`:
*   **Extraction:** The text is extracted from PDFs using PyPDF, or parsed directly from text-based files.
*   **Chunking Logic:** The extracted text is split into overlapping windows using a character-based sliding window (1,000 characters with 200 characters overlap).
*   **Vectorization:** Each text chunk is converted into a dense vector embedding using Google's `gemini-embedding-2` model.
*   **Indexing:** The generated embeddings, chunk text, and page number metadata are stored in a local, persistent **ChromaDB** collection.

### 2. Retrieval Engine
When a user submits a query to `/api/chat`:
*   **Query Embedding:** The query text is converted into a vector representation using the same `gemini-embedding-2` model.
*   **Semantic Search:** ChromaDB queries the collection using the query embedding to find the most contextually relevant chunks based on cosine similarity.
*   **Top-K Filtering:** The top $K$ relevant chunks (default $K=3$) are retrieved along with their corresponding text and page number metadata.

### 3. Generation (Grounding)
*   The selected chunks are compiled into a structural context block.
*   A system prompt instructs the `gemini-2.5-flash` model to answer the user query **strictly** based on the provided text blocks.
*   If the answer is found, the model outputs the answer and cites the Source ID inline (e.g., `[Source ID: chunk_3]`).
*   If the answer is not in the text, it responds: *"I cannot find the answer within the document content."*
*   The response is streamed back to the frontend in real time using Server-Sent Events (SSE).

---

## 🚀 Setup & Execution Guide

Follow these steps to get the Document AI Assistant running locally.

### Prerequisites
*   **Python:** 3.9+
*   **Node.js:** 18+
*   **npm** (or yarn)

---

### Step 1: Set Up the Backend

1.  **Navigate to the backend directory:**
    ```bash
    cd backend
    ```

2.  **Create a virtual environment (Optional but Recommended):**
    ```bash
    python3 -m venv venv
    source venv/bin/activate
    ```

3.  **Install dependencies:**
    ```bash
    pip install -r ../requirements.txt
    ```
    *If `requirements.txt` is not available, run:*
    ```bash
    pip install fastapi uvicorn pydantic pypdf google-genai python-multipart python-dotenv chromadb
    ```

4.  **Configure Environment Variables:**
    Create a `.env` file inside the `backend` directory:
    ```bash
    touch .env
    ```
    Open `.env` and add your **Gemini API Key**:
    ```env
    GEMINI_API_KEY=your_gemini_api_key_here
    ```

5.  **Run the FastAPI Server:**
    ```bash
    python3 main.py
    ```
    The server will start at **`http://127.0.0.1:5000`** with auto-reload enabled.

---

### Step 2: Set Up the Frontend

1.  **Navigate to the frontend directory:**
    ```bash
    cd ../frontend
    ```

2.  **Install dependencies:**
    ```bash
    npm install
    ```

3.  **Start the Vite development server:**
    ```bash
    npm run dev
    ```

4.  **Access the application:**
    Open your browser and navigate to the URL shown in your terminal (typically **`http://localhost:5173`**).

---

## 🔌 API Documentation

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/check` | `GET` | Health check to confirm server status. |
| `/api/upload` | `POST` | Upload and chunk PDF or TXT files. |
| `/api/chat` | `POST` | Interacts with the RAG assistant (SSE stream). |
