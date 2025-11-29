import React from 'react';
import ReactDOM from 'react-dom/client';
import InventoryApp from './App.jsx';
// If you are using Tailwind CSS, ensure you have your main CSS file imported here
import './index.css'; 

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <InventoryApp />
  </React.StrictMode>,
);