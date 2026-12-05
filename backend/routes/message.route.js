import express from "express";
import { protectRoute } from "../middleware/protectRoute.js";
import {
	getConversations,
	getMessages,
	getUnreadMessagesCount,
	searchUsersForChat,
	sendMessage,
} from "../controllers/message.controller.js";

const router = express.Router();

router.get("/conversations", protectRoute, getConversations);
router.get("/unread-count", protectRoute, getUnreadMessagesCount);
router.get("/users", protectRoute, searchUsersForChat);
router.get("/:id", protectRoute, getMessages);
router.post("/send/:id", protectRoute, sendMessage);

export default router;
