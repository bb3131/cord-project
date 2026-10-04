import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import {
	authenticate,
	areFriends,
	addPhoneNumber,
	acceptFriendRequest,
	completeLogin,
	createFriendRequest,
	declineFriendRequest,
	disableTotp,
	enableTotp,
	getMe,
	getRelationships,
	login,
	logout,
	register,
	removeFriend,
	searchUsers,
	startTotpSetup,
	updateMe,
	verifyEmail,
} from './auth.js'
import { deleteInvite, getInvite, getJoinedServers, joinInvite, registerInvite } from './invites.js'
import { getDirectMessages, sendDirectMessage } from './directMessages.js'

const app = express()
const httpServer = createServer(app)
const port = Number(process.env.PORT || 3001)
app.use(cors())
app.use(express.json({ limit: '10mb' }))

const io = new Server(httpServer, { cors: { origin: '*' } })
const directMessageSockets = new Map()

io.on('connection', socket => {
	socket.on('dm:register', user => {
		if (!user?.id) return
		socket.data.dmUser = user
		const sockets = directMessageSockets.get(user.id) || new Set()
		sockets.add(socket.id)
		directMessageSockets.set(user.id, sockets)
	})
	socket.on('dm:call', ({ toUserId, call } = {}) => {
		const caller = socket.data.dmUser
		if (!caller?.id || !toUserId || !areFriends(caller.id, toUserId) || !call?.serverId || !call?.channelId) return
		for (const socketId of directMessageSockets.get(toUserId) || []) {
			io.to(socketId).emit('dm:incoming-call', { ...call, caller })
		}
	})
	const leaveVoice = () => {
		const room = socket.data.voiceRoom
		if (!room) return
		socket.to(room).emit('voice:peer-left', { socketId: socket.id, user: socket.data.voiceUser })
		socket.leave(room)
		socket.data.voiceRoom = null
		socket.data.voiceUser = null
	}

	socket.on('voice:join', ({ serverId, channelId, user }) => {
		if (!serverId || !channelId || !user?.id) return
		leaveVoice()
		const room = `voice:${serverId}:${channelId}`
		const peerIds = [...(io.sockets.adapter.rooms.get(room) || [])]
		const peers = peerIds.map(socketId => ({
			socketId,
			user: io.sockets.sockets.get(socketId)?.data.voiceUser,
		}))
		socket.data.voiceRoom = room
		socket.data.voiceUser = user
		socket.join(room)
		socket.emit('voice:peers', peers)
		socket.to(room).emit('voice:peer-joined', { socketId: socket.id, user })
	})

	socket.on('voice:signal', ({ to, signal }) => {
		const room = socket.data.voiceRoom
		const target = io.sockets.sockets.get(to)
		if (!room || !target || target.data.voiceRoom !== room || !signal) return
		io.to(to).emit('voice:signal', { from: socket.id, user: socket.data.voiceUser, signal })
	})

	socket.on('voice:leave', leaveVoice)
	socket.on('disconnecting', leaveVoice)
	socket.on('disconnect', () => {
		const userId = socket.data.dmUser?.id
		if (!userId) return
		const sockets = directMessageSockets.get(userId)
		sockets?.delete(socket.id)
		if (!sockets?.size) directMessageSockets.delete(userId)
	})
})

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'cord-server' }))
app.post('/api/invites', authenticate, registerInvite)
// Invite previews are public so another account can resolve a shared code.
app.get('/api/invites/:code', getInvite)
app.post('/api/invites/:code/join', authenticate, joinInvite)
app.delete('/api/invites/:code', authenticate, deleteInvite)
app.post('/auth/register', register)
app.post('/auth/verify-email', verifyEmail)
app.post('/auth/login', login)
app.post('/auth/complete-login', completeLogin)
app.post('/auth/logout', authenticate, logout)
app.get('/users/@me', authenticate, getMe)
app.get('/users/@me/relationships', authenticate, getRelationships)
app.get('/users/search', authenticate, searchUsers)
app.post('/users/@me/friend-requests', authenticate, createFriendRequest)
app.post('/users/@me/friend-requests/:userId/accept', authenticate, acceptFriendRequest)
app.post('/users/@me/friend-requests/:userId/decline', authenticate, declineFriendRequest)
app.delete('/users/@me/friends/:userId', authenticate, removeFriend)
app.get('/users/@me/servers', authenticate, getJoinedServers)
app.get('/users/@me/dms/:userId', authenticate, getDirectMessages)
app.post('/users/@me/dms/:userId', authenticate, sendDirectMessage)
app.patch('/users/@me', authenticate, updateMe)
app.post('/users/@me/phone', authenticate, addPhoneNumber)
app.post('/auth/mfa/setup', authenticate, startTotpSetup)
app.post('/auth/mfa/enable', authenticate, enableTotp)
app.post('/auth/mfa/disable', authenticate, disableTotp)
httpServer.listen(port, '0.0.0.0', () => console.log(`Cord server listening on http://localhost:${port}`))
