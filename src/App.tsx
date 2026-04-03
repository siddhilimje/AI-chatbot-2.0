import React, { useState, useRef, useEffect, useMemo } from 'react';
import { GoogleGenAI, GenerateContentResponse } from "@google/genai";
import { 
  Send, MapPin, Calendar, Wallet, Loader2, Plane, Hotel as HotelIcon, 
  Map as MapIcon, Sparkles, User, Bot, Trash2, Plus, Compass, 
  Users, Heart, Zap, Star, DollarSign, Clock, Info, ExternalLink,
  Download, Save, History, X, CheckCircle2, AlertCircle
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { motion, AnimatePresence } from 'motion/react';
import { jsPDF } from "jspdf";

// Initialize Gemini API
// Note: process.env.GEMINI_API_KEY is injected at runtime in this environment.
const getGenAI = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn("GEMINI_API_KEY is missing. Please check your environment variables.");
    return null;
  }
  return new GoogleGenAI({ apiKey });
};

interface Message {
  role: 'user' | 'model';
  text: string;
  id?: string;
}

interface SavedTrip {
  id: string;
  destination: string;
  date: string;
  text: string;
}

type TripType = 'solo' | 'family' | 'adventure' | 'romantic' | 'luxury' | 'budget';

// Custom Markdown Components
const MarkdownComponents = {
  h3: ({ children, ...props }: any) => {
    // Safely get text content from children
    const getText = (nodes: any): string => {
      if (!nodes) return "";
      if (typeof nodes === 'string') return nodes;
      if (Array.isArray(nodes)) return nodes.map(getText).join("");
      if (nodes.props && nodes.props.children) return getText(nodes.props.children);
      return "";
    };

    const content = getText(children);
    
    if (content.startsWith("HOTEL:")) {
      const parts = content.replace("HOTEL:", "").split("|");
      const name = parts[0]?.trim();
      const price = parts[1]?.replace("Price:", "").trim();
      const rating = parts[2]?.replace("Rating:", "").trim();
      
      return (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 my-4 shadow-sm hover:shadow-md transition-shadow group">
          <div className="flex justify-between items-start mb-2">
            <div className="flex items-center gap-2">
              <div className="bg-blue-100 p-2 rounded-lg group-hover:bg-blue-600 transition-colors">
                <HotelIcon className="w-4 h-4 text-blue-600 group-hover:text-white" />
              </div>
              <h4 className="font-bold text-slate-900">{name}</h4>
            </div>
            <div className="flex items-center gap-1 bg-amber-50 px-2 py-1 rounded-md">
              <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
              <span className="text-xs font-bold text-amber-700">{rating}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 text-emerald-600 font-bold text-sm mb-2">
            <DollarSign className="w-3 h-3" />
            <span>{price}</span>
          </div>
        </div>
      );
    }
    
    if (content.startsWith("PLACE:")) {
      const name = content.replace("PLACE:", "").trim();
      return (
        <div className="bg-slate-50 border-l-4 border-blue-500 rounded-r-2xl p-4 my-4 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <MapIcon className="w-4 h-4 text-blue-600" />
            <h4 className="font-bold text-slate-900">{name}</h4>
          </div>
        </div>
      );
    }
    
    return <h3 className="text-lg font-bold mb-2 mt-3" {...props}>{children}</h3>;
  },
  table: ({ children }: any) => (
    <div className="overflow-x-auto my-6 rounded-xl border border-slate-200 shadow-sm">
      <table className="w-full text-sm">{children}</table>
    </div>
  ),
  th: ({ children }: any) => (
    <th className="bg-slate-50 border-b border-slate-200 px-4 py-3 text-left font-bold text-slate-700 uppercase tracking-wider text-[10px]">
      {children}
    </th>
  ),
  td: ({ children }: any) => (
    <td className="border-b border-slate-100 px-4 py-3 text-slate-600">
      {children}
    </td>
  ),
};

export default function App() {
  const [messages, setMessages] = useState<Message[]>([
    { role: 'model', text: "Hello! I'm your AI Travel Companion. I can help you plan the perfect trip. \n\nYou can use the quick-start fields below or just tell me what you're looking for in the chat!", id: 'welcome' }
  ]);
  const [destination, setDestination] = useState('');
  const [budget, setBudget] = useState('');
  const [days, setDays] = useState('');
  const [tripType, setTripType] = useState<TripType>('solo');
  const [chatInput, setChatInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [savedTrips, setSavedTrips] = useState<SavedTrip[]>([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [showSaveToast, setShowSaveToast] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  
  // Initialize Chat Session with System Instruction
  const chatSession = useMemo(() => {
    const ai = getGenAI();
    if (!ai) return null;

    return ai.chats.create({
      model: "gemini-3-flash-preview",
      config: {
        systemInstruction: `You are an expert AI Travel Planner. Your goal is to help users create highly personalized, accurate, and exciting travel itineraries.
        
        GUIDELINES:
        1. INTENT DETECTION: If the user provides destination, budget, and days, generate a full itinerary.
        2. INCOMPLETE QUERIES: If the user is missing key information, ask follow-up questions.
        3. PERSONALIZATION: Tailor recommendations based on the trip type.
        4. STRUCTURED DATA: 
           - For HOTELS: Use the format "### HOTEL: [Name] | Price: [Price] | Rating: [Rating] \n [Description]"
           - For PLACES: Use the format "### PLACE: [Name] \n [Description]"
        5. FORMATTING: Use Markdown. Use tables for budget. Use bold for emphasis.
        6. MEMORY: Refer back to previous preferences.
        7. CONCISENESS: Be helpful but avoid fluff.`,
      },
    });
  }, []);

  // Load saved trips from localStorage
  useEffect(() => {
    const stored = localStorage.getItem('travel_ai_saved_trips');
    if (stored) {
      try {
        setSavedTrips(JSON.parse(stored));
      } catch (e) {
        console.error("Failed to parse saved trips", e);
      }
    }
  }, []);

  // Save trips to localStorage
  useEffect(() => {
    localStorage.setItem('travel_ai_saved_trips', JSON.stringify(savedTrips));
  }, [savedTrips]);

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const clearChat = () => {
    window.location.reload(); 
  };

  const handleSendMessage = async (e: React.FormEvent, customText?: string) => {
    e.preventDefault();
    const textToSend = customText || chatInput;
    if (!textToSend.trim() && !customText) return;

    const newUserMessage: Message = { role: 'user', text: textToSend, id: Date.now().toString() };
    setMessages(prev => [...prev, newUserMessage]);
    setChatInput('');
    setIsLoading(true);
    setError(null);

    if (!chatSession) {
      setError("AI service is currently unavailable. Please check your API key.");
      setIsLoading(false);
      return;
    }

    try {
      const result = await chatSession.sendMessageStream({
        message: textToSend,
      });

      let fullText = "";
      const modelMessageId = (Date.now() + 1).toString();
      setMessages(prev => [...prev, { role: 'model', text: "", id: modelMessageId }]);

      for await (const chunk of result) {
        const chunkText = (chunk as GenerateContentResponse).text || "";
        fullText += chunkText;
        
        setMessages(prev => {
          const newMessages = [...prev];
          newMessages[newMessages.length - 1] = { role: 'model', text: fullText, id: modelMessageId };
          return newMessages;
        });
      }
    } catch (error) {
      console.error("Chat Error:", error);
      setMessages(prev => [...prev, { role: 'model', text: "I'm sorry, I encountered an error. Please try again.", id: Date.now().toString() }]);
    } finally {
      setIsLoading(false);
    }
  };

  const quickPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!destination && !budget && !days) return;
    
    let prompt = "I'd like to plan a trip.";
    if (destination) prompt += ` Destination: ${destination}.`;
    if (budget) prompt += ` Budget: ${budget}.`;
    if (days) prompt += ` Duration: ${days} days.`;
    prompt += ` This is a ${tripType} trip.`;
    
    handleSendMessage(e, prompt);
    setDestination('');
    setBudget('');
    setDays('');
  };

  const saveTrip = (text: string) => {
    if (!text || text.length < 50) return; // Don't save short/empty messages
    
    // Extract destination from text if possible, or use a generic name
    const lines = text.split('\n');
    const titleLine = lines.find(l => l.includes('#')) || "My Trip Plan";
    const cleanTitle = titleLine.replace(/[#*]/g, '').trim();

    const newTrip: SavedTrip = {
      id: Date.now().toString(),
      destination: cleanTitle,
      date: new Date().toLocaleDateString(),
      text: text
    };

    setSavedTrips(prev => [newTrip, ...prev]);
    setShowSaveToast(true);
    setTimeout(() => setShowSaveToast(false), 3000);
  };

  const deleteSavedTrip = (id: string) => {
    setSavedTrips(prev => prev.filter(t => t.id !== id));
  };

  const downloadPDF = (text: string) => {
    try {
      const doc = new jsPDF();
      const margin = 15;
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      
      // Clean up markdown characters for PDF
      const cleanText = text.replace(/[#*`]/g, '').replace(/\|/g, ' ');
      
      doc.setFont("helvetica", "bold");
      doc.setFontSize(22);
      doc.setTextColor(37, 99, 235); // Blue-600
      doc.text("TravelAI Itinerary", margin, 25);
      
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(100, 116, 139); // Slate-500
      doc.text(`Generated on ${new Date().toLocaleDateString()} at ${new Date().toLocaleTimeString()}`, margin, 35);
      
      doc.setDrawColor(226, 232, 240); // Slate-200
      doc.line(margin, 40, pageWidth - margin, 40);
      
      doc.setFontSize(11);
      doc.setTextColor(30, 41, 59); // Slate-800
      
      const splitText = doc.splitTextToSize(cleanText, pageWidth - margin * 2);
      
      let cursorY = 50;
      const lineHeight = 7;
      
      splitText.forEach((line: string) => {
        if (cursorY > pageHeight - margin) {
          doc.addPage();
          cursorY = margin + 10;
        }
        doc.text(line, margin, cursorY);
        cursorY += lineHeight;
      });
      
      doc.save("my-travel-plan.pdf");
    } catch (err) {
      console.error("PDF Generation Error:", err);
      setError("Failed to generate PDF. Please try again.");
    }
  };

  const loadSavedTrip = (trip: SavedTrip) => {
    setMessages(prev => [
      ...prev, 
      { role: 'user', text: `Revisiting saved trip: ${trip.destination}`, id: Date.now().toString() },
      { role: 'model', text: trip.text, id: (Date.now() + 1).toString() }
    ]);
    setIsHistoryOpen(false);
  };

  const tripTypeIcons = {
    solo: <User className="w-4 h-4" />,
    family: <Users className="w-4 h-4" />,
    adventure: <Zap className="w-4 h-4" />,
    romantic: <Heart className="w-4 h-4" />,
    luxury: <Sparkles className="w-4 h-4" />,
    budget: <Wallet className="w-4 h-4" />,
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col font-sans selection:bg-blue-100 relative overflow-hidden">
      {/* Toast Notification */}
      <AnimatePresence>
        {showSaveToast && (
          <motion.div 
            initial={{ opacity: 0, y: -50 }}
            animate={{ opacity: 1, y: 20 }}
            exit={{ opacity: 0, y: -50 }}
            className="fixed top-0 left-1/2 -translate-x-1/2 z-[100] bg-emerald-600 text-white px-6 py-3 rounded-full shadow-xl flex items-center gap-2 font-bold text-sm"
          >
            <CheckCircle2 className="w-5 h-5" />
            Trip saved successfully!
          </motion.div>
        )}
      </AnimatePresence>

      {/* History Sidebar */}
      <AnimatePresence>
        {isHistoryOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsHistoryOpen(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[60]"
            />
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              className="fixed right-0 top-0 bottom-0 w-full max-w-md bg-white z-[70] shadow-2xl flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-5 h-5 text-blue-600" />
                  <h2 className="text-lg font-bold text-slate-900">Saved Trips</h2>
                </div>
                <button onClick={() => setIsHistoryOpen(false)} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {savedTrips.length === 0 ? (
                  <div className="text-center py-12">
                    <History className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                    <p className="text-slate-400 font-medium">No saved trips yet.</p>
                  </div>
                ) : (
                  savedTrips.map(trip => (
                    <div key={trip.id} className="group relative bg-slate-50 border border-slate-100 rounded-2xl p-4 hover:border-blue-200 transition-all">
                      <div className="flex justify-between items-start mb-2">
                        <h3 className="font-bold text-slate-900 line-clamp-1 pr-8">{trip.destination}</h3>
                        <button 
                          onClick={() => deleteSavedTrip(trip.id)}
                          className="absolute top-4 right-4 p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-4">{trip.date}</p>
                      <div className="flex gap-2">
                        <button 
                          onClick={() => loadSavedTrip(trip)}
                          className="flex-1 bg-white border border-slate-200 text-slate-700 text-xs font-bold py-2 rounded-lg hover:bg-blue-50 hover:border-blue-200 transition-all"
                        >
                          View Plan
                        </button>
                        <button 
                          onClick={() => downloadPDF(trip.text)}
                          className="p-2 bg-white border border-slate-200 text-slate-400 hover:text-blue-600 hover:border-blue-200 rounded-lg transition-all"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="bg-white/80 backdrop-blur-md border-b border-slate-200 py-4 px-6 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-gradient-to-br from-blue-600 to-indigo-600 p-2.5 rounded-xl shadow-lg shadow-blue-200">
              <Plane className="text-white w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 leading-tight">TravelAI</h1>
              <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">Intelligent Assistant</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setIsHistoryOpen(true)}
              className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors relative"
              title="Saved Trips"
            >
              <History className="w-5 h-5" />
              {savedTrips.length > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 bg-blue-600 rounded-full border-2 border-white"></span>
              )}
            </button>
            <button 
              onClick={clearChat}
              className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
              title="Reset Chat"
            >
              <Trash2 className="w-5 h-5" />
            </button>
            <div className="h-6 w-px bg-slate-200 mx-1"></div>
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-blue-50 rounded-full border border-blue-100">
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              <span className="text-xs font-bold text-blue-700">Gemini 3 Flash</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Chat Area */}
      <main className="flex-1 overflow-y-auto px-4 py-8 md:px-6">
        <div className="max-w-4xl mx-auto space-y-8">
          <AnimatePresence initial={false}>
            {messages.map((msg, idx) => (
              <motion.div
                key={msg.id || idx}
                initial={{ opacity: 0, y: 20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.3, ease: "easeOut" }}
                className={`flex gap-3 md:gap-4 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {/* Avatar */}
                <div className={`flex-shrink-0 w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center shadow-sm ${
                  msg.role === 'user' ? 'bg-blue-600' : 'bg-white border border-slate-200'
                }`}>
                  {msg.role === 'user' ? (
                    <User className="w-5 h-5 text-white" />
                  ) : (
                    <Bot className="w-5 h-5 text-blue-600" />
                  )}
                </div>

                {/* Bubble */}
                <div 
                  className={`max-w-[85%] md:max-w-[75%] rounded-2xl px-5 py-4 shadow-sm relative ${
                    msg.role === 'user' 
                      ? 'bg-blue-600 text-white rounded-tr-none' 
                      : 'bg-white text-slate-800 border border-slate-200 rounded-tl-none'
                  }`}
                >
                  <div className={`prose prose-slate max-w-none prose-p:leading-relaxed prose-headings:text-slate-900 prose-headings:font-bold prose-strong:text-blue-600 ${
                    msg.role === 'user' ? 'prose-invert prose-strong:text-white' : ''
                  }`}>
                    <ReactMarkdown 
                      remarkPlugins={[remarkGfm]} 
                      components={MarkdownComponents}
                    >
                      {msg.text}
                    </ReactMarkdown>
                  </div>
                  
                  {/* Actions for Model Messages */}
                  {msg.role === 'model' && msg.text.length > 50 && !isLoading && (
                    <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-3">
                      <button 
                        onClick={() => saveTrip(msg.text)}
                        className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-blue-600 transition-colors"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Save Trip
                      </button>
                      <button 
                        onClick={() => downloadPDF(msg.text)}
                        className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-blue-600 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download PDF
                      </button>
                    </div>
                  )}

                  <span className={`absolute -bottom-5 text-[10px] font-bold uppercase tracking-wider text-slate-400 ${
                    msg.role === 'user' ? 'right-0' : 'left-0'
                  }`}>
                    {msg.role === 'user' ? 'You' : 'TravelAI'}
                  </span>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          
          {error && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3 text-red-700 text-sm font-medium"
            >
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <div className="flex-1">{error}</div>
              <button onClick={() => setError(null)} className="p-1 hover:bg-red-100 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}

          {isLoading && messages[messages.length - 1]?.role === 'user' && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex gap-4"
            >
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-white border border-slate-200 flex items-center justify-center shadow-sm">
                <Bot className="w-5 h-5 text-blue-600 animate-pulse" />
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-none px-5 py-4 flex items-center gap-3 shadow-sm">
                <div className="flex gap-1">
                  <span className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                  <span className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                  <span className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce"></span>
                </div>
                <span className="text-slate-500 text-sm font-medium">Thinking...</span>
              </div>
            </motion.div>
          )}
          <div ref={chatEndRef} />
        </div>
      </main>

      {/* Input Section */}
      <footer className="bg-white border-t border-slate-200 p-4 md:p-6 shadow-[0_-4px_20px_-5px_rgba(0,0,0,0.05)]">
        <div className="max-w-4xl mx-auto space-y-4">
          
          {/* Quick Start Fields */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
            <div className="mb-3 flex items-center gap-2">
              <Compass className="w-4 h-4 text-blue-600" />
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Quick Trip Planner</h3>
            </div>
            
            <form onSubmit={quickPlan} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="relative group">
                <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Destination"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs font-medium"
                />
              </div>
              <div className="relative group">
                <Wallet className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Budget"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs font-medium"
                />
              </div>
              <div className="relative group">
                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="number"
                  placeholder="Days"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs font-medium"
                  min="1"
                />
              </div>
              <div className="relative group">
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                  {tripTypeIcons[tripType]}
                </div>
                <select
                  value={tripType}
                  onChange={(e) => setTripType(e.target.value as TripType)}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs font-medium appearance-none cursor-pointer"
                >
                  <option value="solo">Solo Trip</option>
                  <option value="family">Family Trip</option>
                  <option value="adventure">Adventure</option>
                  <option value="romantic">Romantic</option>
                  <option value="luxury">Luxury</option>
                  <option value="budget">Backpacker</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={isLoading || (!destination && !budget && !days)}
                className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold py-2 px-4 rounded-xl transition-all flex items-center justify-center gap-2 text-xs shadow-md shadow-blue-100"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>Add to Plan</span>
              </button>
            </form>
          </div>

          {/* Main Chat Input */}
          <form onSubmit={handleSendMessage} className="relative flex items-center gap-2">
            <input
              type="text"
              placeholder="Ask me anything about your trip..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={isLoading}
              className="flex-1 pl-5 pr-14 py-4 bg-white border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-medium shadow-sm"
            />
            <button
              type="submit"
              disabled={isLoading || !chatInput.trim()}
              className="absolute right-2 p-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 text-white rounded-xl transition-all shadow-lg shadow-blue-100"
            >
              {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            </button>
          </form>
          
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              <Sparkles className="w-3 h-3" />
              <span>Context Aware</span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              <Bot className="w-3 h-3" />
              <span>Follow-up Handling</span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              <Zap className="w-3 h-3" />
              <span>Personalized</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
