import { Server } from "socket.io";
import http from "http";
import express from "express";

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
	cors: {
		origin: ["http://localhost:5173", "http://localhost:5000"],
		credentials: true,
	},
});

const userSocketMap = {}; // { userId: socketId }

export const getReceiverSocketId = (receiverId) => {
	return userSocketMap[receiverId?.toString()];
};

io.on("connection", (socket) => {
	const userId = socket.handshake.query.userId;
	if (userId && userId !== "undefined") {
		userSocketMap[userId.toString()] = socket.id;
		console.log(`🔌 User connected to socket: [${userId}] with socket ID: [${socket.id}]`);
	}

	io.emit("getOnlineUsers", Object.keys(userSocketMap));

	socket.on("typing", ({ receiverId }) => {
		const receiverSocketId = getReceiverSocketId(receiverId);
		if (receiverSocketId && userId) {
			io.to(receiverSocketId).emit("userTyping", { senderId: userId.toString() });
		}
	});

	socket.on("stopTyping", ({ receiverId }) => {
		const receiverSocketId = getReceiverSocketId(receiverId);
		if (receiverSocketId && userId) {
			io.to(receiverSocketId).emit("userStopTyping", { senderId: userId.toString() });
		}
	});

	socket.on("disconnect", () => {
		if (userId) {
			delete userSocketMap[userId.toString()];
			console.log(`❌ User disconnected: [${userId}]`);
		}
		io.emit("getOnlineUsers", Object.keys(userSocketMap));
	});
});

export { app, io, server };