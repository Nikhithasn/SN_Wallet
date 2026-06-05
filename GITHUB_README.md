# 💼 SN Wallet - Personal Expense Manager

A modern, responsive web application for tracking personal expenses and managing budgets with real-time data persistence.

## ✨ Features

- **Budget Management** - Set and track monthly spending limits
- **Expense Tracking** - Record transactions with categories and descriptions
- **Smart Categories** - Pre-configured categories (Food, Transport, Entertainment, Shopping, Bills) with custom options
- **Visual Analytics** - Interactive pie chart showing expense distribution
- **Transaction Filtering** - View transactions by time period (All, Today, 7 Days, 30 Days)
- **Data Persistence** - Auto-save to Firebase backend with local fallback
- **Multi-User Support** - Manage separate profiles for different users
- **Responsive Design** - Works seamlessly on desktop and mobile devices

## 🛠 Tech Stack

### Frontend
- **HTML5** - Semantic markup
- **CSS3** - Modern styling with flexbox and animations
- **Vanilla JavaScript** - Pure JS (no frameworks)
- **Chart.js** - Interactive data visualization

### Backend
- **Node.js** - Runtime environment
- **Express.js** - REST API server
- **Firebase Firestore** - Cloud database
- **Firebase Authentication** - User management

## 🚀 Quick Start

### Prerequisites
- Node.js (v14+)
- Firebase account with Firestore enabled

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/sn-wallet.git
cd sn-wallet

# Install backend dependencies
cd wallet-backend
npm install

# Set up Firebase credentials
# Copy your Firebase config to firebase-config.js

# Start the backend server
npm start
# Server runs on http://localhost:3000
```

### Usage
1. Open `wallet/index.html` in a web browser
2. Log in with your name and email
3. Set your monthly budget
4. Start adding expenses
5. View analytics and filter transactions by time period

## 📁 Project Structure

```
sn-wallet/
├── wallet/                          # Frontend
│   ├── index.html                   # Main dashboard
│   └── assets/
│       ├── css/styles.css           # All styling
│       └── js/script.js             # Application logic
│
└── wallet-backend/                  # Backend
    ├── server.js                    # Express server
    ├── db-firebase.js               # Database operations
    ├── firebase-config.js           # Firebase credentials
    └── package.json                 # Dependencies
```

## 💡 Key Functionality

### Budget Tracking
- Set monthly budget limit
- Track remaining budget in real-time
- Visual indicators for spending percentage

### Transaction Management
- Add/delete transactions
- Categorize expenses automatically
- Add custom categories on-the-fly
- Search and filter transactions

### Analytics
- Pie chart showing category breakdown
- Percentage distribution of spending
- Total spent vs budget remaining
- Days remaining in month calculation

### Data Features
- Firebase Firestore persistence
- Automatic data sync
- Local storage fallback
- Multi-user profiles

## 🎯 Recent Improvements

✅ Fixed data persistence issues  
✅ Added transaction tab filtering  
✅ Implemented scrollable transaction table  
✅ Enhanced date/time display  
✅ Added comprehensive console logging  
✅ Timezone-aware transaction filtering  

## 📊 Example Use Cases

- **Personal Finance** - Track your daily spending
- **Budgeting** - Manage monthly expenses
- **Category Analysis** - Understand where your money goes
- **Financial Goals** - Monitor progress toward savings targets

## 🐛 Known Issues & Solutions

All major bugs have been fixed:
- ✅ Data now persists correctly across page reloads
- ✅ Transaction amounts display correctly (no doubling)
- ✅ Today filter now works with correct timezone handling
- ✅ Graph displays immediately on page load

## 🔐 Security Notes

- Data stored securely in Firebase Firestore
- User authentication via email/name
- Each user's data is isolated
- No sensitive data stored in localStorage (only user reference)

## 🤝 Contributing

Contributions are welcome! Please:
1. Fork the repository
2. Create a feature branch
3. Commit your changes
4. Push to the branch
5. Open a Pull Request

## 📝 License

This project is open source and available under the MIT License.

## 📧 Support

For issues, questions, or suggestions, please open a GitHub issue or contact the maintainer.

---

**Built with ❤️ for personal finance management**
