import React, { useState, useEffect, useCallback } from 'react';
import { 
  initializeApp, getApps, getApp, setLogLevel // setLogLevel imported from app
} from 'firebase/app';
import { 
  getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, serverTimestamp, 
  enableIndexedDbPersistence, 
} from 'firebase/firestore';
import { 
  getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken // Core Auth imports
} from 'firebase/auth';
import { 
  Plus, Trash2, Save, Package, RefreshCw, X, Database, AlertCircle, Link, Check, Info, Zap, DollarSign, Calculator, CloudOff, Cloud
} from 'lucide-react';

// --- 1. Global Firebase Setup (Ensured Single Initialization) ---
// Define placeholder config for non-Canvas environments
const placeholderFirebaseConfig = {
    apiKey: "AIzaSyBorggnCx6tDH9fCMQYQ9_zNyWYlEDThf0",
    authDomain: "good-job-rewards.firebaseapp.com",
    projectId: "good-job-rewards",
    storageBucket: "YOUR_STORAGE_BUCKET",
    messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
    appId: "YOUR_FIREBASE_APP_ID"
};

const firebaseConfig = typeof __firebase_config !== 'undefined' 
    ? JSON.parse(__firebase_config) 
    : placeholderFirebaseConfig;

const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// Initialize App only once (Crucial fix for HMR/Strict Mode stability)
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
const auth = getAuth(app);
const db = getFirestore(app);


// Function to copy text to clipboard (handles iFrame limitations)
const copyToClipboard = (text) => {
  try {
    const tempInput = document.createElement('textarea');
    tempInput.value = text;
    document.body.appendChild(tempInput);
    tempInput.select();
    document.execCommand('copy');
    document.body.removeChild(tempInput);
    return true;
  } catch (err) {
    console.error('Failed to copy text:', err);
    return false;
  }
};

export default function InventoryApp() {
  const [user, setUser] = useState(null);
  const [isAuthReady, setIsAuthReady] = useState(false); 
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  // Initial error state set to null
  const [error, setError] = useState(null); 
  const [isOfflineReady, setIsOfflineReady] = useState(false); 

  // Form State
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});

  // Deep Linking & Modal State
  const [modalItemId, setModalItemId] = useState(null);
  const currentItem = items.find(item => item.id === modalItemId);
  const [copyStatus, setCopyStatus] = useState({});


  // --- 2. Authentication and Readiness Check ---
  useEffect(() => {
    // Keep setLogLevel here for debugging external config issues
    setLogLevel('debug'); 
    
    const initAuth = async () => {
      // Only attempt sign-in if the current user is null (initial state)
      if (auth.currentUser) return;

      const hasCustomToken = typeof __initial_auth_token !== 'undefined' && __initial_auth_token;
      let signedIn = false;

      // 1. Attempt Custom Token Sign-in (Primary method in this environment)
      if (hasCustomToken) {
        try {
          await signInWithCustomToken(auth, __initial_auth_token);
          console.log("Signed in with Custom Token successfully.");
          signedIn = true;
        } catch (err) {
          console.error("Custom Token Sign-in Failed. Error:", err);
          // Do NOT set error yet, we will attempt the fallback (Anonymous)
        }
      }

      // 2. Attempt Anonymous Sign-in (Fallback if custom token fails or is missing)
      if (!signedIn) {
        try {
          await signInAnonymously(auth);
          console.log("Signed in Anonymously successfully (Fallback).");
        } catch (err) {
          console.error("Anonymous Sign-in Failed. Error:", err);
          // This is the final failure point - set a critical error
          setError(`FATAL AUTH FAILURE: ${err.code}. Check if Anonymous Auth is enabled in Firebase Console.`); 
        }
      }
    };
    initAuth();
    
    // 3. Auth State Listener (Sets readiness)
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      // Once this fires, regardless of user being null or an object, Auth is finalized
      setIsAuthReady(true); 
    });
    
    return () => unsubscribe();
  }, []);
  
  // --- 3. Enable Firestore Offline Persistence (Runs once after initialization) ---
  useEffect(() => {
    if (isAuthReady && db && !isOfflineReady) { // Only run if auth is ready and not yet enabled
      enableIndexedDbPersistence(db)
        .then(() => {
          console.log("Firestore persistence enabled successfully.");
          setIsOfflineReady(true);
        })
        .catch((err) => {
          // Log errors but don't prevent the app from running online
          console.warn("Firestore persistence failed:", err.code);
        });
    }
  }, [isAuthReady, isOfflineReady]); // Dependency on isAuthReady ensures stability


  // --- 4. Real-Time Database Listener (READ - DEPENDS ON AUTH READY) ---
  useEffect(() => {
    // Crucial check: If authentication is not yet ready, or if it failed and user is null, stop.
    if (!isAuthReady || !user) {
        if (isAuthReady && !user && !error) {
             // If auth is ready, but user is null, and no error was set in initAuth, something failed silently.
             setError("Cannot load data. Authentication finalized but user is null.");
        }
        return; 
    }

    // Path for public/shared data
    const q = query(collection(db, 'artifacts', appId, 'public', 'data', 'inventory'));

    const unsubscribe = onSnapshot(q, 
      (snapshot) => {
        const inventoryList = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
          quantity: doc.data().quantity || 0,
          price: doc.data().price || 0,
        }));
        inventoryList.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setItems(inventoryList);
        setLoading(false);
      },
      (err) => {
        console.error("Data Fetch Error (Permission Denied/Network):", err);
        // This often means "Permission Denied" due to security rules
        setError(`Failed to load inventory data: ${err.code}. Check security rules.`);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user, isAuthReady, error]); // Now depends on user and isAuthReady


  // --- 5. Deep Link Handler ---
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.slice(1);
      if (hash.startsWith('item/')) {
        const itemId = hash.substring(5);
        setModalItemId(itemId);
      } else {
        setModalItemId(null);
      }
    };
    
    handleHashChange(); 
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // --- 6. Database Operations ---

  const handleAddItem = async (e) => {
    e.preventDefault();
    if (!newItemName || !newItemQty) return;

    try {
      // Check if user is authenticated before writing
      if (!user) {
        setError("Cannot add item: User not authenticated.");
        return;
      }
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'inventory'), {
        name: newItemName,
        quantity: parseInt(newItemQty),
        price: parseFloat(newItemPrice) || 0,
        createdAt: serverTimestamp()
      });
      setNewItemName('');
      setNewItemQty('');
      setNewItemPrice('');
    } catch (err) {
      setError(`Failed to add item: ${err.code}. Check write permissions.`);
      console.error(err);
    }
  };

  const handleDelete = async (id) => {
    // IMPORTANT: Custom modal should be used instead of window.confirm in a production/iFrame environment.
    if (window.confirm(`Are you sure you want to delete the item with ID: ${id}?`)) { 
        try {
          if (!user) {
            setError("Cannot delete item: User not authenticated.");
            return;
          }
          await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'inventory', id));
        } catch (err) {
          setError(`Failed to delete item: ${err.code}. Check write permissions.`);
        }
    }
  };

  const startEditing = (item) => {
    setEditingId(item.id);
    setEditForm({ ...item });
  };

  const saveEdit = async () => {
    try {
      if (!user) {
        setError("Cannot save edit: User not authenticated.");
        return;
      }
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'inventory', editingId), {
        name: editForm.name,
        quantity: parseInt(editForm.quantity),
        price: parseFloat(editForm.price)
      });
      setEditingId(null);
    } catch (err) {
      setError(`Failed to update item: ${err.code}. Check write permissions.`);
    }
  };
  
  const handleQuickUpdate = async (id, currentQty, amount) => {
    const newQty = currentQty + amount;
    
    if (newQty < 0) {
      setError("Cannot set quantity below zero.");
      return;
    }

    try {
      if (!user) {
        setError("Cannot update quantity: User not authenticated.");
        return;
      }
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'inventory', id), {
        quantity: newQty,
      });
    } catch (err) {
      setError(`Failed to quickly update item quantity: ${err.code}.`);
      console.error(err);
    }
  };
  
  const handleGetNfcLink = (itemId) => {
    const link = `${window.location.origin}${window.location.pathname}#item/${itemId}`;
    if (copyToClipboard(link)) {
      setCopyStatus({ [itemId]: 'copied' });
    } else {
      setCopyStatus({ [itemId]: 'error' });
      console.error("Failed to copy link.");
    }
    setTimeout(() => setCopyStatus({}), 3000);
  };

  const handleOpenDetails = (itemId) => {
    window.location.hash = `#item/${itemId}`;
  };

  const closeModal = () => {
    window.location.hash = ''; 
  };

  // --- Item Detail Modal Component (REDESIGNED) ---
  const ItemDetailModal = ({ item }) => {
    if (!item) return null;

    const totalValue = (item.quantity * item.price).toFixed(2);
    
    return (
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200" onClick={closeModal}>
        <div 
          className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden transform scale-100 transition-all"
          onClick={e => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-4 bg-slate-50 border-b border-slate-100 flex justify-between items-center">
             <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Item Details</span>
                <h3 className="text-xl font-bold text-slate-800 leading-tight">{item.name}</h3>
             </div>
            <button onClick={closeModal} className="p-2 bg-slate-200 text-slate-600 rounded-full hover:bg-slate-300 transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6">
            
            {/* 1. Quick Increment Buttons (Top) */}
            <div className="mb-8">
               <div className="text-center text-xs font-bold text-slate-400 uppercase tracking-wider">Quick Add Stock</div>
               <div className="flex gap-2 justify-center">
                  {[1, 2, 3, 4, 5].map(amount => (
                    <button
                      key={amount}
                      onClick={() => handleQuickUpdate(item.id, item.quantity, amount)}
                      className="flex-1 h-12 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold text-lg shadow-lg shadow-indigo-200 transition-all"
                    >
                      +{amount}
                    </button>
                  ))}
               </div>
            </div>

            {/* 2. Massive Quantity Display (Hero) */}
            <div className="text-center mb-8 relative group">
                <div className="text-sm font-bold text-slate-500 uppercase tracking-widest mb-1">Current Quantity</div>
                
                {/* Visual indicator ring */}
                <div className="inline-block relative">
                    <div className="text-8xl font-black text-slate-900 leading-none tracking-tighter">
                        {item.quantity}
                    </div>
                    {/* Optional decrement button subtly placed */}
                     <button
                        onClick={() => handleQuickUpdate(item.id, item.quantity, -1)}
                        disabled={item.quantity <= 0} // Disable if already 0
                        className="absolute -right-8 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full bg-red-100 text-red-600 hover:bg-red-200 transition-opacity disabled:opacity-30 disabled:hover:bg-red-100"
                        title="Remove 1"
                      >
                        -1
                      </button>
                </div>
            </div>

            {/* 3. Secondary Stats Grid */}
            <div className="grid grid-cols-2 gap-4">
               <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                  <div className="flex items-center gap-2 mb-1 text-slate-400">
                     <DollarSign className="w-4 h-4" />
                     <span className="text-xs font-bold uppercase">Unit Price</span>
                  </div>
                  <div className="text-xl font-bold text-slate-700">${item.price.toFixed(2)}</div>
               </div>
               
               <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-100">
                  <div className="flex items-center gap-2 mb-1 text-emerald-600/70">
                     <Calculator className="w-4 h-4" />
                     <span className="text-xs font-bold uppercase">Total Value</span>
                  </div>
                  <div className="text-xl font-bold text-emerald-700">${totalValue}</div>
               </div>
            </div>

             {/* Footer ID */}
             <div className="mt-6 text-center">
                <code className="text-[10px] text-slate-300 bg-slate-50 px-2 py-1 rounded">ID: {item.id}</code>
             </div>

          </div>
        </div>
      </div>
    );
  };
  
  // If authentication state is not yet confirmed, show a dedicated loading state
  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="text-center text-slate-500">
          <RefreshCw className="w-10 h-10 animate-spin mx-auto mb-3 text-indigo-500" />
          <p className="font-semibold">Securing Database Connection...</p>
          <p className="text-sm">Waiting for authentication check. Check console for debug logs.</p>
        </div>
      </div>
    );
  }


  return (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-800 p-4 md:p-8">
      {currentItem && <ItemDetailModal item={currentItem} />}

      <div className="max-w-4xl mx-auto">
        
        {/* Header */}
        <div className="bg-white rounded-t-xl p-6 shadow-sm border-b border-slate-200 flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2 text-indigo-700">
              <Database className="w-6 h-6" />
              Live Inventory DB
            </h1>
            <p className="text-slate-500 text-sm mt-1">
              Connected to Firebase Firestore • Real-time Sync
            </p>
          </div>
          
          <div className="flex flex-col items-end gap-1">
            {/* Status Indicator */}
            <div className="flex items-center gap-2 text-xs font-medium">
              <div className={`w-3 h-3 rounded-full ${user ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'}`}></div>
              <span className="text-slate-500">
                {user ? 'Database Connected' : 'Anonymous/Offline'}
              </span>
            </div>
            
            {/* Offline Status */}
            <div className={`flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${isOfflineReady ? 'bg-indigo-100 text-indigo-600' : 'bg-slate-200 text-slate-500'}`}>
                {isOfflineReady ? <CloudOff className="w-3 h-3" /> : <Cloud className="w-3 h-3" />}
                {isOfflineReady ? 'Offline Ready' : 'Online Only'}
            </div>

          </div>
        </div>

        {/* Error Banner (Made more visible) */}
        {error && (
          <div className="bg-red-100 text-red-800 p-4 flex items-start gap-3 text-sm border-l-4 border-red-500 rounded-b-lg font-mono">
            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Database Error:</p>
              <p>{error}</p>
              <button onClick={() => setError(null)} className="mt-2 text-red-600 hover:text-red-900 underline">Click to dismiss</button>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <div className="bg-white rounded-b-xl shadow-lg overflow-hidden flex flex-col md:flex-row">
          
          {/* Left Panel: Add Item Form */}
          <div className="md:w-1/3 bg-slate-50 p-6 border-r border-slate-200">
            <h2 className="font-semibold mb-4 flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-600" /> Add New Item
            </h2>
            <form onSubmit={handleAddItem} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Product Name</label>
                <input 
                  type="text" 
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
                  placeholder="e.g. Widget A"
                />
              </div>
              <div className="flex gap-2">
                <div className="w-1/2">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Qty</label>
                  <input 
                    type="number" 
                    value={newItemQty}
                    onChange={(e) => setNewItemQty(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                    placeholder="0"
                  />
                </div>
                <div className="w-1/2">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Price ($)</label>
                  <input 
                    type="number" 
                    step="0.01"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                    placeholder="0.00"
                  />
                </div>
              </div>
              <button 
                type="submit" 
                disabled={!user || !newItemName}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded shadow-md transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
              >
                <Save className="w-4 h-4" /> Save to DB
              </button>
            </form>
          </div>

          {/* Right Panel: Inventory List */}
          <div className="md:w-2/3 p-0 bg-white">
            <div className="p-4 bg-white border-b border-slate-100 flex justify-between items-center sticky top-0">
              <h2 className="font-semibold flex items-center gap-2">
                <Package className="w-4 h-4 text-indigo-600" /> Current Inventory
              </h2>
              <span className="text-xs text-slate-400 font-mono">
                {items.length} records found
              </span>
            </div>

            <div className="overflow-y-auto max-h-[500px]">
              {loading ? (
                <div className="p-8 text-center text-slate-400">
                  <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-2" />
                  Loading data...
                </div>
              ) : items.length === 0 ? (
                <div className="p-8 text-center text-slate-400">
                  <p>Database is empty.</p>
                  <p className="text-sm">Add items using the form on the left.</p>
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-500 font-medium border-b border-slate-100">
                    <tr>
                      <th className="p-3 pl-6">Item Name</th>
                      <th className="p-3 w-20 text-center">Qty</th>
                      <th className="p-3 w-24 text-right">Price</th>
                      <th className="p-3 w-40 text-center">NFC Link / Actions</th> 
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50 transition-colors group">
                        {editingId === item.id ? (
                          // Editing Mode Row
                          <>
                            <td className="p-2 pl-4">
                              <input 
                                className="w-full border border-indigo-300 rounded px-2 py-1 outline-none"
                                value={editForm.name}
                                onChange={(e) => setEditForm({...editForm, name: e.target.value})}
                              />
                            </td>
                            <td className="p-2">
                              <input 
                                type="number"
                                className="w-full border border-indigo-300 rounded px-2 py-1 text-center outline-none"
                                value={editForm.quantity}
                                onChange={(e) => setEditForm({...editForm, quantity: e.target.value})}
                              />
                            </td>
                            <td className="p-2">
                               <input 
                                type="number"
                                step="0.01"
                                className="w-full border border-indigo-300 rounded px-2 py-1 text-right outline-none"
                                value={editForm.price}
                                onChange={(e) => setEditForm({...editForm, price: e.target.value})}
                              />
                            </td>
                            <td className="p-2 text-center">
                              <div className="flex justify-center gap-2">
                                <button onClick={saveEdit} className="p-1 px-3 bg-emerald-100 text-emerald-700 rounded hover:bg-emerald-200 flex items-center gap-1">
                                  <Save className="w-4 h-4" /> Save
                                </button>
                                <button onClick={() => setEditingId(null)} className="p-1 px-3 bg-slate-100 text-slate-700 rounded hover:bg-slate-200 flex items-center gap-1">
                                  <X className="w-4 h-4" /> Cancel
                                </button>
                              </div>
                            </td>
                          </>
                        ) : (
                          // View Mode Row
                          <>
                            <td className="p-3 pl-6 font-medium text-slate-700" onClick={() => handleOpenDetails(item.id)}>
                               <span className="cursor-pointer hover:text-indigo-600 transition-colors">{item.name}</span>
                            </td>
                            <td className="p-3 text-center">
                              <span className={`px-2 py-1 rounded-full text-xs font-bold ${
                                item.quantity < 5 ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-600'
                              }`}>
                                {item.quantity}
                              </span>
                            </td>
                            <td className="p-3 text-right font-mono text-slate-600">
                              ${item.price.toFixed(2)}
                            </td>
                            
                            {/* NFC Link / Actions Column */}
                            <td className="p-3 text-center">
                              <div className="flex justify-center gap-2 items-center">
                                {/* Virtual NFC Tap Button */}
                                <button 
                                  onClick={() => handleOpenDetails(item.id)}
                                  className="p-1 text-emerald-500 hover:text-emerald-700 rounded transition-colors"
                                  title="Simulate NFC Tap (Open Details)"
                                >
                                  <Zap className="w-5 h-5" />
                                </button>
                                
                                <button
                                    onClick={() => handleGetNfcLink(item.id)}
                                    className="p-1 text-indigo-500 hover:text-indigo-700 rounded transition-colors"
                                    title="Copy URL for Ntag215 programming"
                                >
                                    {copyStatus[item.id] === 'copied' ? <Check className="w-4 h-4 text-emerald-500" /> : <Link className="w-4 h-4" />}
                                </button>
                                
                                <button 
                                  onClick={() => startEditing(item)}
                                  className="text-slate-500 hover:text-slate-700"
                                  title="Edit Item"
                                >
                                  <Info className="w-4 h-4" />
                                </button>
                                
                                <button 
                                  onClick={() => handleDelete(item.id)}
                                  className="text-red-400 hover:text-red-600"
                                  title="Delete Item"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
        
        <div className="mt-4 text-center text-xs text-slate-400">
          Database Path: /artifacts/{appId}/public/data/inventory
          <br/>
          User ID: {user ? user.uid : '...'}
        </div>
      </div>
    </div>
  );
}