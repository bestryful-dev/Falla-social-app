import { useState, useEffect, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
	MessageSquare,
	Search,
	Send,
	Image as ImageIcon,
	X,
	ArrowLeft,
	ArrowRight,
	Check,
	CheckCheck,
	Sparkles,
} from "lucide-react";
import toast from "react-hot-toast";

import LoadingSpinner from "../../components/common/LoadingSpinner";
import { useLanguage } from "../../context/LanguageContext";
import { useSocket } from "../../context/SocketContext";
import { formatPostDate } from "../../utils/date";
import { compressImageToWebP } from "../../utils/compressImage";

const MessagesPage = () => {
	const [searchParams, setSearchParams] = useSearchParams();
	const initialUserId = searchParams.get("userId");

	const [selectedUserId, setSelectedUserId] = useState(initialUserId || null);
	const [searchQuery, setSearchQuery] = useState("");
	const [messageText, setMessageText] = useState("");
	const [imgPreview, setImgPreview] = useState(null);
	const [isOtherTyping, setIsOtherTyping] = useState(false);

	const imgInputRef = useRef(null);
	const messagesEndRef = useRef(null);
	const typingTimeoutRef = useRef(null);

	const queryClient = useQueryClient();
	const { t, isRTL, language } = useLanguage();
	const { socket, onlineUsers } = useSocket();
	const { data: authUser } = useQuery({ queryKey: ["authUser"] });

	// Sync URL query param if navigated from a profile
	useEffect(() => {
		if (initialUserId) {
			setSelectedUserId(initialUserId);
		}
	}, [initialUserId]);

	// 1. Fetch conversations
	const {
		data: conversations = [],
		isLoading: isLoadingConvs,
		isError: isErrorConvs,
		error: convsError,
	} = useQuery({
		queryKey: ["conversations"],
		queryFn: async () => {
			const res = await fetch("/api/messages/conversations");
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || "Failed to load conversations");
			return Array.isArray(data) ? data : [];
		},
	});

	// 2. Search users when searchQuery is non-empty
	const { data: searchedUsers = [], isFetching: isSearchingUsers } = useQuery({
		queryKey: ["chatUserSearch", searchQuery],
		queryFn: async () => {
			const res = await fetch(`/api/messages/users?q=${encodeURIComponent(searchQuery.trim())}`);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || "Failed to search users");
			return Array.isArray(data) ? data : [];
		},
		enabled: searchQuery.trim().length > 0,
	});

	// 3. Fetch messages for selectedUserId
	const {
		data: activeChatData,
		isLoading: isLoadingMessages,
		isError: isErrorMessages,
		error: messagesError,
	} = useQuery({
		queryKey: ["messages", selectedUserId],
		queryFn: async () => {
			const res = await fetch(`/api/messages/${selectedUserId}`);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || "Failed to load messages");
			// Refresh unread counts after marking read
			queryClient.invalidateQueries({ queryKey: ["unreadMessagesCount"] });
			queryClient.invalidateQueries({ queryKey: ["conversations"] });
			return data;
		},
		enabled: !!selectedUserId,
	});

	const otherUser = activeChatData?.otherUser;
	const messages = activeChatData?.messages || [];

	// 4. Real-time Socket.io listeners for chat
	useEffect(() => {
		if (!socket) return;

		const handleNewMessage = (newMessage) => {
			const senderId = newMessage.senderId?.toString();
			// If we are currently viewing the chat with this sender, append & mark read
			if (selectedUserId && senderId === selectedUserId.toString()) {
				queryClient.setQueryData(["messages", selectedUserId], (old) => {
					if (!old) return old;
					const exists = (old.messages || []).some((m) => m._id === newMessage._id);
					if (exists) return old;
					return {
						...old,
						messages: [...(old.messages || []), newMessage],
					};
				});
				// Trigger refetch so server marks it read immediately
				fetch(`/api/messages/${selectedUserId}`).then(() => {
					queryClient.invalidateQueries({ queryKey: ["unreadMessagesCount"] });
				});
			} else {
				queryClient.invalidateQueries({ queryKey: ["unreadMessagesCount"] });
			}
			queryClient.invalidateQueries({ queryKey: ["conversations"] });
		};

		const handleMessagesRead = ({ byUserId }) => {
			if (selectedUserId && byUserId === selectedUserId.toString()) {
				queryClient.setQueryData(["messages", selectedUserId], (old) => {
					if (!old) return old;
					return {
						...old,
						messages: (old.messages || []).map((m) => ({ ...m, read: true })),
					};
				});
			}
		};

		const handleUserTyping = ({ senderId }) => {
			if (selectedUserId && senderId === selectedUserId.toString()) {
				setIsOtherTyping(true);
			}
		};

		const handleUserStopTyping = ({ senderId }) => {
			if (selectedUserId && senderId === selectedUserId.toString()) {
				setIsOtherTyping(false);
			}
		};

		socket.on("newMessage", handleNewMessage);
		socket.on("messagesRead", handleMessagesRead);
		socket.on("userTyping", handleUserTyping);
		socket.on("userStopTyping", handleUserStopTyping);

		return () => {
			socket.off("newMessage", handleNewMessage);
			socket.off("messagesRead", handleMessagesRead);
			socket.off("userTyping", handleUserTyping);
			socket.off("userStopTyping", handleUserStopTyping);
		};
	}, [socket, selectedUserId, queryClient]);

	// Reset typing indicator when switching chats
	useEffect(() => {
		setIsOtherTyping(false);
	}, [selectedUserId]);

	// Scroll to bottom when messages change
	useEffect(() => {
		if (messages.length > 0) {
			messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
		}
	}, [messages.length, selectedUserId]);

	// 5. Send message mutation
	const { mutate: sendMessageMutation, isPending: isSending } = useMutation({
		mutationFn: async ({ text, img }) => {
			const res = await fetch(`/api/messages/send/${selectedUserId}`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ text, img }),
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || "Failed to send message");
			return data;
		},
		onSuccess: (newMsg) => {
			setMessageText("");
			setImgPreview(null);
			if (imgInputRef.current) imgInputRef.current.value = null;
			if (socket && selectedUserId) {
				socket.emit("stopTyping", { receiverId: selectedUserId });
			}

			queryClient.setQueryData(["messages", selectedUserId], (old) => {
				if (!old) return old;
				const exists = (old.messages || []).some((m) => m._id === newMsg._id);
				if (exists) return old;
				return {
					...old,
					messages: [...(old.messages || []), newMsg],
				};
			});
			queryClient.invalidateQueries({ queryKey: ["conversations"] });
		},
		onError: (err) => {
			toast.error(err.message);
		},
	});

	const handleSelectChat = (userId) => {
		setSelectedUserId(userId);
		setSearchParams({ userId });
		setSearchQuery("");
	};

	const handleBackToList = () => {
		setSelectedUserId(null);
		setSearchParams({});
	};

	const handleImgChange = async (e) => {
		const file = e.target.files[0];
		if (!file) return;
		try {
			const compressedWebP = await compressImageToWebP(file, {
				maxWidth: 1200,
				maxHeight: 1200,
				quality: 0.8,
			});
			setImgPreview(compressedWebP);
		} catch {
			toast.error("Failed to process image");
		}
	};

	const handleTypingChange = (e) => {
		setMessageText(e.target.value);
		if (!socket || !selectedUserId) return;

		socket.emit("typing", { receiverId: selectedUserId });
		if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
		typingTimeoutRef.current = setTimeout(() => {
			socket.emit("stopTyping", { receiverId: selectedUserId });
		}, 1500);
	};

	const handleSend = (e) => {
		e.preventDefault();
		if ((!messageText.trim() && !imgPreview) || isSending || !selectedUserId) return;
		sendMessageMutation({ text: messageText, img: imgPreview });
	};

	const isOtherOnline = selectedUserId && onlineUsers.includes(selectedUserId.toString());

	return (
		<div className='flex-1 ltr:border-r rtl:border-l border-black/10 dark:border-white/[0.08] h-full max-w-4xl w-full flex overflow-hidden transition-colors duration-200'>
			{/* Left / Conversations Pane */}
			<div
				className={`w-full md:w-80 lg:w-[340px] shrink-0 min-h-0 ltr:border-r rtl:border-l border-black/10 dark:border-white/[0.08] flex flex-col bg-base-100/80 dark:bg-[#0d111a]/60 ${
					selectedUserId ? "hidden md:flex" : "flex"
				}`}
			>
				{/* Header */}
				<div className='p-4 border-b border-black/10 dark:border-white/[0.08] flex items-center gap-2.5'>
					<div className='p-2 rounded-2xl bg-indigo-500/10 text-indigo-500 border border-indigo-500/20'>
						<MessageSquare className='w-4 h-4' />
					</div>
					<div className='text-start'>
						<h1 className='font-bold text-base text-slate-900 dark:text-white leading-tight'>
							{t("messagesTitle") || "Messages"}
						</h1>
						<p className='text-[11px] text-slate-500 dark:text-slate-400'>
							{t("messagesSubtitle") || "Direct real-time conversations"}
						</p>
					</div>
				</div>

				{/* Search Bar */}
				<div className='p-3 border-b border-black/5 dark:border-white/[0.05]'>
					<div className='relative flex items-center'>
						<Search className={`w-4 h-4 text-slate-400 absolute ${isRTL ? "right-3" : "left-3"} pointer-events-none`} />
						<input
							type='text'
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder={t("searchUsersPlaceholder") || "Search people to message..."}
							className={`w-full glass-input rounded-xl py-2 text-xs text-start ${
								isRTL ? "pr-9 pl-8" : "pl-9 pr-8"
							}`}
						/>
						{searchQuery && (
							<button
								type='button'
								onClick={() => setSearchQuery("")}
								className={`absolute ${isRTL ? "left-2.5" : "right-2.5"} text-slate-400 hover:text-slate-600`}
							>
								<X className='w-3.5 h-3.5' />
							</button>
						)}
					</div>
				</div>

				{/* List: Search Results OR Conversations */}
				<div className='flex-1 overflow-y-auto divide-y divide-black/5 dark:divide-white/[0.04]'>
					{searchQuery.trim().length > 0 ? (
						isSearchingUsers ? (
							<div className='flex justify-center py-8'>
								<LoadingSpinner size='md' />
							</div>
						) : searchedUsers.length === 0 ? (
							<div className='text-center py-10 text-xs text-slate-400'>
								{t("userNotFoundTitle") || "No users found"}
							</div>
						) : (
							searchedUsers.map((u) => {
								const isOnline = onlineUsers.includes(u._id?.toString());
								return (
									<button
										key={u._id}
										type='button'
										onClick={() => handleSelectChat(u._id)}
										className='w-full flex items-center gap-3 p-3.5 hover:bg-indigo-500/10 transition text-start'
									>
										<div className='relative shrink-0'>
											<img
												src={u.profileImg || "/avatar-placeholder.png"}
												alt={u.username}
												className='w-11 h-11 rounded-2xl object-cover ring-1 ring-black/10 dark:ring-white/10'
											/>
											{isOnline && (
												<span className='absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 rounded-full ring-2 ring-base-100' />
											)}
										</div>
										<div className='flex flex-col min-w-0 flex-1'>
											<span className='font-bold text-xs text-slate-900 dark:text-white truncate'>
												{u.fullName}
											</span>
											<span className='text-[11px] text-slate-500 truncate'>@{u.username}</span>
										</div>
									</button>
								);
							})
						)
					) : isLoadingConvs ? (
						<div className='flex justify-center py-12'>
							<LoadingSpinner size='md' />
						</div>
					) : isErrorConvs ? (
						<div className='text-center py-10 px-4 text-xs text-rose-500'>
							{convsError?.message || "Failed to load conversations"}
						</div>
					) : conversations.length === 0 ? (
						<div className='flex flex-col items-center justify-center p-10 text-center'>
							<div className='w-14 h-14 rounded-3xl bg-base-200 dark:bg-surface-100 border border-black/5 dark:border-white/10 flex items-center justify-center text-indigo-500 mb-3'>
								<Sparkles className='w-6 h-6' />
							</div>
							<h3 className='font-bold text-sm text-slate-800 dark:text-slate-200'>
								{t("noConversationsYet") || "No conversations yet"}
							</h3>
							<p className='text-xs text-slate-500 mt-1 max-w-[220px]'>
								{t("noConversationsDesc") || "Search for someone above or visit a profile to start chatting!"}
							</p>
						</div>
					) : (
						conversations.map((conv) => {
							const p = conv.participant;
							const isSelected = selectedUserId === p._id;
							const isOnline = onlineUsers.includes(p._id?.toString());
							const lastMsgText = conv.lastMessage?.text
								? conv.lastMessage.text
								: conv.lastMessage?.img
								? `📷 ${t("photoLabel") || "Photo"}`
								: "";

							return (
								<button
									key={conv._id}
									type='button'
									onClick={() => handleSelectChat(p._id)}
									className={`w-full flex items-center gap-3 p-3.5 transition-all duration-150 text-start relative ${
										isSelected
											? "bg-indigo-500/15 dark:bg-indigo-500/20"
											: "hover:bg-base-200/60 dark:hover:bg-surface-100/50"
									}`}
								>
									<div className='relative shrink-0'>
										<img
											src={p.profileImg || "/avatar-placeholder.png"}
											alt={p.username}
											className='w-11 h-11 rounded-2xl object-cover ring-1 ring-black/10 dark:ring-white/10'
										/>
										{isOnline && (
											<span className='absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 rounded-full ring-2 ring-base-100' />
										)}
									</div>

									<div className='flex flex-col flex-1 min-w-0'>
										<div className='flex items-center justify-between gap-2'>
											<span className='font-bold text-xs text-slate-900 dark:text-white truncate'>
												{p.fullName}
											</span>
											{conv.lastMessage?.createdAt && (
												<span className='text-[10px] text-slate-400 shrink-0'>
													{formatPostDate(conv.lastMessage.createdAt, language)}
												</span>
											)}
										</div>

										<div className='flex items-center justify-between gap-2 mt-0.5'>
											<p className='text-[11px] text-slate-500 dark:text-slate-400 truncate'>
												{lastMsgText || `@${p.username}`}
											</p>
											{conv.unreadCount > 0 && (
												<span className='px-1.5 py-0.5 rounded-full bg-indigo-500 text-white text-[10px] font-bold shrink-0'>
													{conv.unreadCount}
												</span>
											)}
										</div>
									</div>
								</button>
							);
						})
					)}
				</div>
			</div>

			{/* Right / Active Chat Pane */}
			<div className={`flex-1 flex flex-col min-h-0 min-w-0 bg-base-100/40 dark:bg-[#0b0f19]/40 ${!selectedUserId ? "hidden md:flex" : "flex"}`}>
				{!selectedUserId ? (
					<div className='flex-1 flex flex-col items-center justify-center p-10 text-center'>
						<div className='w-16 h-16 rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-500 mb-4'>
							<MessageSquare className='w-8 h-8' />
						</div>
						<h2 className='font-bold text-base text-slate-900 dark:text-white'>
							{t("selectConversation") || "Select a conversation"}
						</h2>
						<p className='text-xs text-slate-500 dark:text-slate-400 max-w-xs mt-1'>
							{t("selectConversationDesc") || "Choose a chat from the list or search for a user to start messaging."}
						</p>
					</div>
				) : isLoadingMessages ? (
					<div className='flex-1 flex items-center justify-center'>
						<LoadingSpinner size='lg' />
					</div>
				) : isErrorMessages ? (
					<div className='flex-1 flex flex-col items-center justify-center p-8 text-center'>
						<p className='text-xs text-rose-500 font-semibold mb-3'>
							{messagesError?.message || "Failed to load chat"}
						</p>
						<button
							type='button'
							onClick={handleBackToList}
							className='gradient-btn px-4 py-2 rounded-xl text-xs'
						>
							{t("backToFeed") || "Back"}
						</button>
					</div>
				) : (
					<>
						{/* Chat Header */}
						<div className='shrink-0 px-4 py-3 border-b border-black/10 dark:border-white/[0.08] bg-base-100/90 dark:bg-[#0d111a]/85 backdrop-blur-xl flex items-center gap-3'>
							<button
								type='button'
								onClick={handleBackToList}
								className='md:hidden p-1.5 rounded-xl text-slate-500 hover:text-indigo-500 hover:bg-black/5 dark:hover:bg-white/5 transition'
							>
								{isRTL ? <ArrowRight className='w-5 h-5' /> : <ArrowLeft className='w-5 h-5' />}
							</button>

							<Link to={`/profile/${otherUser?.username}`} className='relative shrink-0'>
								<img
									src={otherUser?.profileImg || "/avatar-placeholder.png"}
									alt={otherUser?.username}
									className='w-10 h-10 rounded-2xl object-cover ring-2 ring-black/10 dark:ring-white/10'
								/>
								{isOtherOnline && (
									<span className='absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 rounded-full ring-2 ring-base-100' />
								)}
							</Link>

							<div className='flex flex-col min-w-0 text-start'>
								<Link
									to={`/profile/${otherUser?.username}`}
									className='font-bold text-sm text-slate-900 dark:text-white hover:text-indigo-500 transition truncate'
								>
									{otherUser?.fullName}
								</Link>
								<span className='text-[11px] font-medium'>
									{isOtherTyping ? (
										<span className='text-indigo-500 animate-pulse'>{t("typingStatus") || "typing..."}</span>
									) : isOtherOnline ? (
										<span className='text-emerald-500'>{t("onlineStatus") || "Online"}</span>
									) : (
										<span className='text-slate-400'>@{otherUser?.username}</span>
									)}
								</span>
							</div>
						</div>

						{/* Messages Thread */}
						<div className='flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-2.5'>
							{messages.length === 0 && (
								<div className='flex-1 flex flex-col items-center justify-center text-slate-400 text-xs py-12'>
									<Sparkles className='w-6 h-6 mb-2 text-indigo-400' />
									<p>Say hi to @{otherUser?.username}!</p>
								</div>
							)}

							{messages.map((msg, idx) => {
								const isMyMsg = msg.senderId?.toString() === authUser?._id?.toString();
								// Inverted language-aware alignment consistent with comments:
								// In LTR (English): My messages on RIGHT, others on LEFT
								// In RTL (Arabic): My messages on LEFT, others on RIGHT
								const alignRight = isRTL ? !isMyMsg : isMyMsg;

								return (
									<div key={msg._id || idx} className={`flex w-full ${alignRight ? "justify-end" : "justify-start"}`}>
										<div
											className={`max-w-[78%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 border text-start transition-all ${
												isMyMsg
													? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
													: "bg-base-200 dark:bg-surface-100/80 text-slate-800 dark:text-slate-100 border-black/5 dark:border-white/[0.06]"
											}`}
										>
											{msg.img && (
												<img
													src={msg.img}
													alt='attachment'
													className='rounded-xl max-h-60 w-auto object-contain mb-1.5'
												/>
											)}
											{msg.text && (
												<p className='text-xs sm:text-[13px] leading-relaxed break-words whitespace-pre-line'>
													{msg.text}
												</p>
											)}
											<div
												className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${
													isMyMsg ? "text-indigo-200" : "text-slate-400"
												}`}
											>
												<span>{formatPostDate(msg.createdAt, language)}</span>
												{isMyMsg && (
													msg.read ? <CheckCheck className='w-3 h-3 text-sky-300' /> : <Check className='w-3 h-3' />
												)}
											</div>
										</div>
									</div>
								);
							})}
							<div ref={messagesEndRef} />
						</div>

						{/* Message Input Area */}
						<div className='shrink-0 p-3 border-t border-black/10 dark:border-white/[0.08] bg-base-100/90 dark:bg-[#0d111a]/85 backdrop-blur-xl'>
							{imgPreview && (
								<div className='relative inline-block mb-2'>
									<img
										src={imgPreview}
										alt='Preview'
										className='h-20 w-auto rounded-xl object-cover border border-black/10 dark:border-white/10'
									/>
									<button
										type='button'
										onClick={() => {
											setImgPreview(null);
											if (imgInputRef.current) imgInputRef.current.value = null;
										}}
										className='absolute -top-2 -right-2 p-1 rounded-full bg-rose-500 text-white shadow'
									>
										<X className='w-3 h-3' />
									</button>
								</div>
							)}

							<form onSubmit={handleSend} className='flex items-center gap-2'>
								<input
									type='file'
									accept='image/*'
									hidden
									ref={imgInputRef}
									onChange={handleImgChange}
								/>
								<button
									type='button'
									onClick={() => imgInputRef.current?.click()}
									className='p-2.5 rounded-xl text-slate-500 hover:text-indigo-500 hover:bg-indigo-500/10 transition shrink-0'
									title={t("image") || "Image"}
								>
									<ImageIcon className='w-4 h-4' />
								</button>

								<input
									type='text'
									value={messageText}
									onChange={handleTypingChange}
									placeholder={t("typeMessagePlaceholder") || "Type a message..."}
									className='flex-1 glass-input rounded-xl px-3.5 py-2.5 text-xs text-start focus:ring-1 focus:ring-indigo-500'
								/>

								<button
									type='submit'
									disabled={isSending || (!messageText.trim() && !imgPreview)}
									className='gradient-btn p-2.5 rounded-xl flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed shrink-0'
								>
									{isSending ? (
										<LoadingSpinner size='xs' />
									) : (
										<Send className={`w-4 h-4 ${isRTL ? "rotate-180" : ""}`} />
									)}
								</button>
							</form>
						</div>
					</>
				)}
			</div>
		</div>
	);
};

export default MessagesPage;
