import {sqliteTable,text,integer,primaryKey,index,uniqueIndex} from 'drizzle-orm/sqlite-core';
export const rooms=sqliteTable('rooms',{id:text('id').primaryKey(),state:text('state').notNull(),revision:integer('revision').notNull(),updatedAt:integer('updated_at').notNull()});
export const participants=sqliteTable('participants',{roomId:text('room_id').notNull(),clientId:text('client_id').notNull(),seenAt:integer('seen_at').notNull()},t=>[primaryKey({columns:[t.roomId,t.clientId]}),index('participants_room_seen').on(t.roomId,t.seenAt)]);
export const limits=sqliteTable('limits',{key:text('key').primaryKey(),count:integer('count').notNull()});

export const captureEvents=sqliteTable('capture_events',{
 id:integer('id').primaryKey({autoIncrement:true}), room:text('room').notNull(), stream:text('stream').notNull(),
 seq:integer('seq').notNull(), take:integer('take').notNull(), ms:integer('ms').notNull(),
 top:integer('top').notNull(), bottom:integer('bottom').notNull(), bpm:integer('bpm').notNull(),
 kit:integer('kit').notNull(), step:integer('step').notNull(), hits:integer('hits').notNull(),
 finished:integer('finished'),received:integer('received').notNull(),name:text('name'),
 topSound:integer('top_sound'),bottomSound:integer('bottom_sound')
},t=>[uniqueIndex('capture_sequence').on(t.room,t.stream,t.seq),index('capture_take').on(t.room,t.stream,t.take,t.seq),index('capture_live').on(t.room,t.id),index('capture_finished').on(t.room,t.top,t.bottom,t.id)]);
export const takeComments=sqliteTable('take_comments',{
 id:integer('id').primaryKey({autoIncrement:true}),
 eventId:integer('event_id').notNull().references(()=>captureEvents.id,{onDelete:'cascade'}),
 requestId:text('request_id').notNull(),body:text('body').notNull(),createdAt:integer('created_at').notNull()
},t=>[uniqueIndex('take_comment_request').on(t.eventId,t.requestId),index('take_comment_page').on(t.eventId,t.id)]);
export const captureBoards=sqliteTable('capture_boards',{
 room:text('room').primaryKey(), stream:text('stream').notNull(), top:integer('top').notNull(),bottom:integer('bottom').notNull(),
 bpm:integer('bpm').notNull(),lost:integer('lost').notNull(),seen:integer('seen').notNull(),
 step:integer('step'),stepAt:integer('step_at'),kit:integer('kit'),
 manual:integer('manual').notNull().default(0),active:integer('active').notNull().default(0),
 elapsed:integer('elapsed').notNull().default(0),wanted:integer('wanted').notNull().default(0),
 libraryRevision:integer('library_revision').notNull().default(0),
 topSound:integer('top_sound'),bottomSound:integer('bottom_sound'),soundRevision:integer('sound_revision'),
 desiredTopSound:integer('desired_top_sound'),desiredBottomSound:integer('desired_bottom_sound'),
 desiredSoundRevision:integer('desired_sound_revision'),
 songStream:text('song_stream'),song:text('song'),
 songCommandRevision:integer('song_command_revision'),songCommandRun:integer('song_command_run'),
 songWatchedAt:integer('song_watched_at'),songConfirmedCue:text('song_confirmed_cue'),
 desiredSongInstrument:integer('desired_song_instrument'),songInstrumentRevision:integer('song_instrument_revision'),
 songSelection:text('song_selection')
});

export const retiredCaptureStreams=sqliteTable('retired_capture_streams',{
 room:text('room').notNull(),stream:text('stream').notNull()
},t=>[primaryKey({columns:[t.room,t.stream]})]);

export const deletedTakes=sqliteTable('deleted_takes',{
 room:text('room').notNull(),stream:text('stream').notNull(),take:integer('take').notNull()
},t=>[primaryKey({columns:[t.room,t.stream,t.take]})]);
