const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const path = require('path');
const os = require('os');
const QRCode = require('qrcode');

const app = express();
const server = http.createServer(app);
const io = socketIO(server);

const PORT = process.env.PORT || 3000;

// Game state
const gameState = {
    players: new Map(),
    currentGame: null,
    lobbyCode: Math.random().toString(36).substring(2, 8).toUpperCase()
};

// Serve static files
app.use(express.static('public'));

// Routes
app.get('/', (req, res) => {
    // Detect mobile devices and serve mobile-optimized version
    const userAgent = req.headers['user-agent'] || '';
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
    
    if (isMobile) {
        res.sendFile(path.join(__dirname, 'public', 'mobile.html'));
    } else {
        res.sendFile(path.join(__dirname, 'public', 'index.html'));
    }
});

// Force mobile version
app.get('/mobile', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'mobile.html'));
});

// Force desktop version  
app.get('/desktop', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/host', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'host.html'));
});

// QR Code route
app.get('/qr', async (req, res) => {
    try {
        const localIP = getLocalIP();
        const url = `http://${localIP}:${PORT}`;
        const qr = await QRCode.toDataURL(url);
        res.json({ qr, url });
    } catch (err) {
        res.status(500).json({ error: 'Failed to generate QR code' });
    }
});

// Socket.io connection
io.on('connection', (socket) => {
    console.log('New connection:', socket.id);

    socket.on('joinLobby', (playerName) => {
        const player = {
            id: socket.id,
            name: playerName,
            health: 100, // Full beer = 100, empty = 0
            score: 0,
            color: `hsl(${Math.random() * 360}, 70%, 60%)`
        };
        
        gameState.players.set(socket.id, player);
        socket.join('lobby');
        
        io.emit('playerJoined', player);
        io.emit('updatePlayers', Array.from(gameState.players.values()));
        
        socket.emit('lobbyJoined', {
            lobbyCode: gameState.lobbyCode,
            players: Array.from(gameState.players.values())
        });
    });

    socket.on('startGame', (gameType) => {
        if (gameState.players.size < 2) {
            socket.emit('error', 'Need at least 2 players to start');
            return;
        }
        
        gameState.currentGame = gameType;
        io.emit('gameStarted', { 
            gameType, 
            players: Array.from(gameState.players.values()) 
        });
    });

    socket.on('playerAction', (action) => {
        const player = gameState.players.get(socket.id);
        if (!player) return;

        // Handle different game actions
        switch(gameState.currentGame) {
            case 'spinWheel':
                handleSpinWheel(socket, player, action);
                break;
            case 'quickTap':
                handleQuickTap(socket, player, action);
                break;
        }
    });

    socket.on('takeDrink', (amount) => {
        const player = gameState.players.get(socket.id);
        if (!player) return;
        
        player.health = Math.max(0, player.health - amount);
        io.emit('playerDrank', { playerId: socket.id, newHealth: player.health });
        
        if (player.health === 0) {
            io.emit('playerFinishedDrink', player);
        }
    });

    socket.on('disconnect', () => {
        gameState.players.delete(socket.id);
        io.emit('playerLeft', socket.id);
        io.emit('updatePlayers', Array.from(gameState.players.values()));
    });
});

// Game handlers
function handleSpinWheel(socket, player, action) {
    if (action.type === 'spin') {
        const result = Math.floor(Math.random() * 8); // 8 segments on wheel
        const penalties = [5, 10, 15, 20, 0, 25, 30, 0]; // Drink amounts
        const penalty = penalties[result];
        
        io.emit('wheelSpun', {
            playerId: socket.id,
            result: result,
            penalty: penalty
        });
        
        if (penalty > 0) {
            player.health = Math.max(0, player.health - penalty);
            io.emit('updatePlayers', Array.from(gameState.players.values()));
        }
    }
}

function handleQuickTap(socket, player, action) {
    if (action.type === 'tap') {
        player.score = (player.score || 0) + 1;
        io.emit('playerTapped', {
            playerId: socket.id,
            score: player.score
        });
    }
}

// Get local IP address
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

server.listen(PORT, '0.0.0.0', () => {
    const localIP = getLocalIP();
    console.log(`🍺 Jack in the Pub running!`);
    console.log(`🎮 Host screen:`);
    console.log(`   - http://localhost:${PORT}/host (on this computer)`);
    console.log(`   - http://${localIP}:${PORT}/host (from other devices)`);
    console.log(`📱 Players join at:`);
    console.log(`   - http://localhost:${PORT} (on this computer)`);
    console.log(`   - http://${localIP}:${PORT} (from phones/tablets)`);
    console.log(`🔑 Lobby code: ${gameState.lobbyCode}`);
    console.log(`\n💡 For phones: Use ${localIP}:${PORT}`);
});