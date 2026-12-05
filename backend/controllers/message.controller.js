import Conversation from "../models/conversation.model.js";
import Message from "../models/message.model.js";
import User from "../models/user.model.js";
import { uploadBase64Image } from "../lib/utils/uploadthing.js";
import { getReceiverSocketId, io } from "../socket/socket.js";

export const getConversations = async (req, res) => {
	try {
		const userId = req.user._id;

		const conversations = await Conversation.find({
			participants: userId,
		})
			.populate({
				path: "participants",
				select: "username fullName profileImg",
			})
			.sort({ updatedAt: -1 });

		// Attach unread count per conversation & filter out current user from participants for convenience
		const formatted = await Promise.all(
			conversations.map(async (conv) => {
				const otherParticipant = conv.participants.find(
					(p) => p._id.toString() !== userId.toString()
				);
				if (!otherParticipant) return null;

				const unreadCount = await Message.countDocuments({
					senderId: otherParticipant._id,
					receiverId: userId,
					read: false,
				});

				return {
					_id: conv._id,
					participant: otherParticipant,
					lastMessage: conv.lastMessage,
					unreadCount,
					updatedAt: conv.updatedAt,
				};
			})
		);

		res.status(200).json(formatted.filter(Boolean));
	} catch (error) {
		console.log("Error in getConversations controller:", error.message);
		res.status(500).json({ error: "Internal server error" });
	}
};

export const getMessages = async (req, res) => {
	try {
		const { id: userToChatId } = req.params;
		const senderId = req.user._id;

		const otherUser = await User.findById(userToChatId).select("username fullName profileImg");
		if (!otherUser) {
			return res.status(404).json({ error: "User not found" });
		}

		const conversation = await Conversation.findOne({
			participants: { $all: [senderId, userToChatId] },
		}).populate("messages");

		// Mark unread messages from this user as read
		const updateResult = await Message.updateMany(
			{ senderId: userToChatId, receiverId: senderId, read: false },
			{ $set: { read: true } }
		);

		if (updateResult.modifiedCount > 0) {
			const otherSocketId = getReceiverSocketId(userToChatId);
			if (otherSocketId) {
				io.to(otherSocketId).emit("messagesRead", { byUserId: senderId.toString() });
			}
		}

		res.status(200).json({
			otherUser,
			messages: conversation ? conversation.messages : [],
		});
	} catch (error) {
		console.log("Error in getMessages controller:", error.message);
		res.status(500).json({ error: "Internal server error" });
	}
};

export const sendMessage = async (req, res) => {
	try {
		const { text, img } = req.body;
		const { id: receiverId } = req.params;
		const senderId = req.user._id;

		if ((!text || !text.trim()) && !img) {
			return res.status(400).json({ error: "Message text or image is required" });
		}

		if (senderId.toString() === receiverId.toString()) {
			return res.status(400).json({ error: "Cannot send message to yourself" });
		}

		const receiver = await User.findById(receiverId).select("_id");
		if (!receiver) {
			return res.status(404).json({ error: "Recipient not found" });
		}

		let uploadedImgUrl = "";
		if (img) {
			uploadedImgUrl = await uploadBase64Image(img);
		}

		let conversation = await Conversation.findOne({
			participants: { $all: [senderId, receiverId] },
		});

		if (!conversation) {
			conversation = await Conversation.create({
				participants: [senderId, receiverId],
			});
		}

		const newMessage = new Message({
			senderId,
			receiverId,
			text: text ? text.trim() : "",
			img: uploadedImgUrl,
		});

		conversation.messages.push(newMessage._id);
		conversation.lastMessage = {
			text: newMessage.text,
			img: newMessage.img,
			senderId,
			createdAt: new Date(),
		};

		await Promise.all([conversation.save(), newMessage.save()]);

		// Real-time Socket.io delivery
		const receiverSocketId = getReceiverSocketId(receiverId);
		if (receiverSocketId) {
			io.to(receiverSocketId).emit("newMessage", newMessage);
		}

		res.status(201).json(newMessage);
	} catch (error) {
		console.log("Error in sendMessage controller:", error.message);
		res.status(500).json({ error: "Internal server error" });
	}
};

export const getUnreadMessagesCount = async (req, res) => {
	try {
		const userId = req.user._id;
		const count = await Message.countDocuments({
			receiverId: userId,
			read: false,
		});
		res.status(200).json({ count });
	} catch (error) {
		console.log("Error in getUnreadMessagesCount controller:", error.message);
		res.status(500).json({ error: "Internal server error" });
	}
};

export const searchUsersForChat = async (req, res) => {
	try {
		const userId = req.user._id;
		const q = (req.query.q || "").trim();

		const filter = {
			_id: { $ne: userId },
			...(q
				? {
						$or: [
							{ username: { $regex: q, $options: "i" } },
							{ fullName: { $regex: q, $options: "i" } },
						],
				  }
				: {}),
		};

		const users = await User.find(filter)
			.select("username fullName profileImg")
			.limit(15);

		res.status(200).json(users);
	} catch (error) {
		console.log("Error in searchUsersForChat controller:", error.message);
		res.status(500).json({ error: "Internal server error" });
	}
};
