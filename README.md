# 🏨 Haven – AI Hostel Management System

**Haven** is an AI-powered Hostel Management System designed to simplify and automate common hostel operations through a web-based dashboard and an intelligent tool-calling AI assistant.

The system combines **AI, database management, room allocation, incident monitoring, policy retrieval, and hostel services** into a single application.

## 🚀 Features

* 🤖 **AI Hostel Assistant** – Ask questions and get answers using a real tool-calling AI agent.
* 🛏️ **Room Management** – View room availability and allocate residents based on eligibility.
* 👥 **Student Management** – Manage resident information and hostel records.
* 🚨 **Incident Monitoring** – Track hostel incidents and prioritize them based on severity.
* 📋 **Policy Assistant** – Search and retrieve relevant information from the hostel handbook.
* 🔔 **Notifications** – Generate hostel-related notifications and administrator drafts.
* 💰 **Fee Information** – View hostel and mess fee records.
* 📊 **Live Dashboard** – Monitor hostel capacity, vacancies, incidents, and services.
* 🔐 **Role-Based Access** – Separate Admin, Parent, and Student profiles.
* 🧠 **Decision Support** – The AI can analyze information and suggest actions while administrator approval is required for sensitive operations.

## 🛠️ Technology Stack

* **Frontend:** HTML, CSS, JavaScript
* **Backend:** Node.js
* **Database:** SQLite
* **AI:** Groq API
* **AI Model:** GPT-based LLM
* **Retrieval:** SQLite FTS5
* **Architecture:** Tool-calling AI Agent

## 📁 Project Structure

```text
HOSTEL-MANAGEMENT-SYSTEM/
│
├── src/                  # Application source code
├── public/               # Frontend files
├── policies/             # Hostel handbook and policies
├── scripts/              # Utility and testing scripts
├── .env.example          # Environment variable template
├── package.json          # Node.js dependencies and scripts
├── Start Haven.cmd       # Start the application
└── README.md             # Project documentation
```

## ⚙️ Setup

### 1. Clone the repository

```bash
git clone https://github.com/Vishal-Harsh/HOSTEL-MANAGEMENT-SYSTEM.git
```

### 2. Open the project

```bash
cd HOSTEL-MANAGEMENT-SYSTEM
```

### 3. Configure the API key

Create a `.env` file using `.env.example`:

```env
LLM_API_KEY=your_api_key
LLM_MODEL=your_model
PORT=4173
```

**Never upload `.env` or your API key to GitHub.**

### 4. Install dependencies

```bash
npm install
```

### 5. Start the application

```bash
npm start
```

Then open:

```text
http://127.0.0.1:4173
```

You can also use **Start Haven.cmd** to launch the application.

## 🤖 AI Agent

The AI assistant uses a **tool-calling architecture**.

Instead of directly generating answers for every request, the agent can select approved tools to retrieve information from the hostel system.

Example:

```text
User
  ↓
AI Assistant
  ↓
Selects appropriate tool
  ↓
Hostel Database / Policy Search
  ↓
Tool Result
  ↓
AI Assistant
  ↓
Response
```

The agent can work with hostel information such as:

* Room availability
* Student records
* Hostel policies
* Incidents
* Fees
* Services
* Notifications

Sensitive actions require administrator approval.

## 🧠 Intelligent Room Allocation

The system uses predefined hostel rules and constraints when matching students with rooms.

The allocation process considers factors such as:

* Room availability
* Capacity
* Student requirements
* Hostel rules
* Eligibility constraints

The system does not simply assign the first available room.

## 🔎 Policy Retrieval

Hostel policies are stored in the local handbook and indexed using **SQLite FTS5**.

When a user asks a policy-related question:

```text
Question
   ↓
Policy Search
   ↓
Relevant Handbook Sections
   ↓
AI
   ↓
Answer with Retrieved Information
```

This allows the assistant to answer questions using the actual hostel policy data instead of relying only on the model's general knowledge.

## 🧪 Testing

Run the test suite:

```bash
npm test
```

Run project checks:

```bash
npm run check
```

To verify the AI API connection:

```bash
npm run verify:api
```

## 🔒 Security

* API keys are stored in `.env`.
* `.env` is excluded from Git.
* API keys are never sent to the browser.
* AI actions are restricted to approved tools.
* Sensitive operations require administrator approval.
* The system does not allow the AI to execute arbitrary SQL.

## ⚠️ Disclaimer

This project is a **demonstration/academic project**. All student records, hostel data, fee information, contacts, and policies are fictional and intended only for testing and demonstration.

## 👨‍💻 Author

**Vishal Harsh**

GitHub:
https://github.com/Vishal-Harsh
