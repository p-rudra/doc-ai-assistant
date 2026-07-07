import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, 
  Send, 
  FileText, 
  Sparkles, 
  BookOpen, 
  AlertCircle, 
  CheckCircle2, 
  Loader2 
} from 'lucide-react';
import './App.css';

function App() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sources, setSources] = useState([]);
  const [uploadStatus, setUploadStatus] = useState('');
  const chatWindowRef = useRef(null);

  // Auto-scroll chat to the bottom on new interactions
  useEffect(() => {
    if (chatWindowRef.current) {
      chatWindowRef.current.scrollTop = chatWindowRef.current.scrollHeight;
    }
  }, [messages]);

  // Handle uploading and parsing the PDF/TXT document
  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadStatus('Processing document chunks...');
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch('http://127.0.0.1:5000/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) throw new Error('Failed to index document');
      const data = await response.json();
      setUploadStatus(`Ready! (${data.totalChunks} chunks structured)`);
    } catch (error) {
      console.error(error);
      setUploadStatus('Upload failed. Check format.');
    }
  };

  // Handle sending chat messages
  const handleSendMessage = async () => {
    const trimmedInput = input.trim();
    if (!trimmedInput) return;

    // Append user query to chat screen state
    const userMessage = { sender: 'user', text: trimmedInput };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');

    try {
      const response = await fetch('http://127.0.0.1:5000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmedInput }),
      });

      if (!response.ok) throw new Error('API server down');

      // Append empty assistant message to receive incoming stream
      setMessages((prev) => [...prev, { sender: 'ai', text: '' }]);

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmedLine = line.trim();
          if (!trimmedLine) continue;

          if (trimmedLine.startsWith('data: ')) {
            const jsonStr = trimmedLine.slice(6);
            try {
              const data = JSON.parse(jsonStr);
              if (data.type === 'content') {
                const textChunk = data.text;
                setMessages((prev) => {
                  const nextMessages = [...prev];
                  const lastIdx = nextMessages.length - 1;
                  if (lastIdx >= 0 && nextMessages[lastIdx].sender === 'ai') {
                    nextMessages[lastIdx] = {
                      ...nextMessages[lastIdx],
                      text: nextMessages[lastIdx].text + textChunk
                    };
                  }
                  return nextMessages;
                });
              } else if (data.type === 'sources') {
                setSources(data.sources || []);
              } else if (data.type === 'error') {
                console.error("Stream error:", data.error);
                setMessages((prev) => {
                  const nextMessages = [...prev];
                  const lastIdx = nextMessages.length - 1;
                  if (lastIdx >= 0 && nextMessages[lastIdx].sender === 'ai') {
                    nextMessages[lastIdx] = {
                      ...nextMessages[lastIdx],
                      text: nextMessages[lastIdx].text + `\n\n[Error: ${data.error}]`
                    };
                  }
                  return nextMessages;
                });
              }
            } catch (err) {
              console.error("Error parsing stream chunk:", err, trimmedLine);
            }
          }
        }
      }
    } catch (error) {
      console.error(error);
      setMessages((prev) => {
        const nextMessages = [...prev];
        const lastIdx = nextMessages.length - 1;
        if (lastIdx >= 0 && nextMessages[lastIdx].sender === 'ai') {
          nextMessages[lastIdx] = {
            ...nextMessages[lastIdx],
            text: nextMessages[lastIdx].text || 'Error connecting to RAG assistant engine.'
          };
          return nextMessages;
        } else {
          return [
            ...prev,
            { sender: 'ai', text: 'Error connecting to RAG assistant engine.' }
          ];
        }
      });
    }
  };

  // Helper to render premium status badges
  const renderStatus = () => {
    const status = uploadStatus || '';
    if (status.includes('Processing')) {
      return (
        <div className="status-badge processing">
          <Loader2 className="status-icon spin" size={14} />
          <span>Processing</span>
        </div>
      );
    } else if (status.startsWith('Ready!')) {
      const match = status.match(/\(([^)]+)\)/);
      const detail = match ? match[1] : 'Structured';
      return (
        <div className="status-badge ready">
          <CheckCircle2 className="status-icon" size={14} />
          <span>Ready • {detail}</span>
        </div>
      );
    } else if (status.includes('failed')) {
      return (
        <div className="status-badge failed">
          <AlertCircle className="status-icon" size={14} />
          <span>Failed</span>
        </div>
      );
    } else {
      return (
        <div className="status-badge idle">
          <FileText className="status-icon" size={14} />
          <span>Idle</span>
        </div>
      );
    }
  };

  return (
    <div className="app-container">
      {/* Top Application Bar */}
      <header className="app-header">
        <div className="header-logo-container">
          <Sparkles className="header-icon" size={20} />
          <h1>Document AI Assistant</h1>
        </div>
        <div className="upload-section">
          <input
            type="file"
            id="file-upload"
            accept=".pdf,.txt"
            onChange={handleFileUpload}
            style={{ display: 'none' }}
          />
          <label htmlFor="file-upload" className="upload-btn">
            <Upload size={14} />
            <span>Upload Document</span>
          </label>
          {renderStatus()}
        </div>
      </header>

      {/* Main Grid Panels */}
      <div className="main-content">
        {/* Workspace Chat Area */}
        <main className="chat-section">
          <div className="chat-window" ref={chatWindowRef}>
            {messages.length === 0 ? (
              <div className="chat-empty-state">
                <div className="empty-icon-wrapper">
                  <Sparkles className="empty-icon animate-pulse" size={28} />
                </div>
                <h3 className="empty-title">Ask anything about your document</h3>
                <p className="empty-description">
                  Upload a PDF or TXT document using the button above, and start typing to extract grounded insights.
                </p>
              </div>
            ) : (
              messages.map((msg, index) => (
                <div key={index} className={`message ${msg.sender}`}>
                  {msg.text}
                </div>
              ))
            )}
          </div>

          <div className="input-bar-container">
            <div className="input-bar">
              <input
                type="text"
                placeholder="Query your document..."
                className="chat-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
              />
              <button className="send-btn" onClick={handleSendMessage} aria-label="Send">
                <Send size={15} />
              </button>
            </div>
          </div>
        </main>

        {/* Workspace Sources Area */}
        <aside className="sources-sidebar">
          <div className="sidebar-header">
            <BookOpen size={16} className="sidebar-icon" />
            <h2 className="sidebar-title">Grounded Context Sources</h2>
          </div>
          <div className="sidebar-content">
            {sources.length === 0 ? (
              <div className="sources-empty-state">
                <BookOpen className="empty-icon" size={24} />
                <h4 className="empty-title">Sources</h4>
                <p className="empty-description">Relevant document references will appear here.</p>
              </div>
            ) : (
              sources.map((src) => (
                <div key={src.id} className="source-card">
                  <span className="source-meta">
                    {src.id.toUpperCase()} • PAGE {src.pageNumber}
                  </span>
                  <p className="source-snippet">"{src.text}"</p>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export default App;