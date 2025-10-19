const { Client, GatewayIntentBits, EmbedBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, REST, Routes } = require('discord.js');
const fs = require('fs');
const ytdl = require('@distube/ytdl-core');
const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus } = require('@discordjs/voice');
const { google } = require('googleapis');
const axios = require('axios');
const ytdlp = require('@distube/yt-dlp');
const playdl = require('play-dl');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildVoiceStates,
    ],
});

const youtube = google.youtube({
    version: 'v3',
    auth: 'API-ключ', // Замени на свой API-ключ YouTube
});

const BOT_NAME = "Крошка Джои";
const CREATOR_IDS = ["ID-креатора1", "ID-креатора2"];
const AFK_CHANNEL_ID = "ID афк-румы";
const GENERAL_CHANNEL_ID = "ID главной румы";
const BANNED_ROLE_ID = "ID роли забаненных";
const MUSIC_CHANNEL_ID = "00000000000"; // ID голосового канала для музыки
const PREFIX = ".";
const CLIENT_ID = "ID клиента";
const GUILD_ID = "ID сервера";
const FFMPEG_PATH = 'C:\ffmpeg\ffmpeg-7.0.1-essentials_build\bin\ffmpeg.exe'; // Замени на свой путь к ffmpeg.exe (опционально если тебе надо этот костыль)

// Хранилища данных
let warns = new Map();
let afkTimeouts = new Map();
let bannedUserRoles = new Map();
let bannedMessageAttempts = new Map();
let rpgData = new Map();
let sessionData = new Map();
let visitHistory = new Map();
const musicQueue = [];
let isPlaying = false;
const audioPlayer = createAudioPlayer();

const DATA_FILE = './memory.json';

function logError(error) {
    fs.appendFileSync('error.log', `${new Date().toISOString()} - ${error.stack}\n`);
}

function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
            warns = new Map(Object.entries(data.warns || {}));
            bannedUserRoles = new Map(Object.entries(data.bannedUserRoles || {}));
            bannedMessageAttempts = new Map(Object.entries(data.bannedMessageAttempts || {}));
            rpgData = new Map(Object.entries(data.rpgData || {}));
            visitHistory = new Map(Object.entries(data.visitHistory || {}));
            console.log('Данные загружены из memory.json');
        } else {
            console.log('memory.json не найден, создаём новый');
        }
    } catch (error) {
        logError(error);
    }
}

function saveData() {
    try {
        const data = {
            warns: Object.fromEntries(warns),
            bannedUserRoles: Object.fromEntries(bannedUserRoles),
            bannedMessageAttempts: Object.fromEntries(bannedMessageAttempts),
            rpgData: Object.fromEntries(rpgData),
            visitHistory: Object.fromEntries(visitHistory),
        };
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
        console.log('Данные сохранены в memory.json');
    } catch (error) {
        logError(error);
    }
}

loadData();

const commands = [
    new SlashCommandBuilder()
        .setName('audite')
        .setDescription('Админ-функция. В разработке')
        .addStringOption(option =>
            option.setName('текст')
                .setDescription('Сообщение для отправки')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('message_id')
                .setDescription('ID сообщения для ответа (опционально)')
                .setRequired(false))
].map(command => command.toJSON());

const rest = new REST({ version: '10' }).setToken('ТУТ ТВОЙ ТОКЕН');

(async () => {
    try {
        console.log('Регистрирую слеш-команды...');
        await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
        console.log('Слеш-команды зарегистрированы!');
    } catch (error) {
        logError(error);
    }
})();

client.once('ready', () => {
    console.log(`${BOT_NAME} Обновлен до версии 0.5 и готов к работе!`);
    sendUpdateMessage();
    startDailyGreeting();
    startMusicPlayback();
});

async function sendUpdateMessage() {
    const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
    if (generalChannel) {
        const updateEmbed = new EmbedBuilder()
            .setColor('#FFD700')
            .setTitle('🔥 Крошка Джои обновлен до версии 0.5! 🔥')
            .setDescription(
                'Фановое обновление, кожаные мешки! Что нового:\n' +
                '- РПГ: уровни, ранги, время в голосе (.ролплей)\n' +
                '- Обновлена .инфо: время онлайн, история посещений\n' +
                '- Музыка .музыка, .пропустить, .стоп, .очередь\n' +
                '- Обновление памяти бота\n' +
                '- Логи ошибок в error.log\n' +
                'Тестите, но осторожно, я сломанный!'
            )
            .setTimestamp();
        await generalChannel.send({ embeds: [updateEmbed] });
    }
}

async function startMusicPlayback() {
    const voiceChannel = client.channels.cache.get(MUSIC_CHANNEL_ID);
    if (!voiceChannel) {
        console.error('Музыкальный канал не найден!');
        return;
    }

    try {
        const connection = joinVoiceChannel({
            channelId: MUSIC_CHANNEL_ID,
            guildId: GUILD_ID,
            adapterCreator: voiceChannel.guild.voiceAdapterCreator,
        });
        console.log(`Подключился к каналу: ${voiceChannel.name} (${MUSIC_CHANNEL_ID})`);
        connection.subscribe(audioPlayer);

        audioPlayer.on(AudioPlayerStatus.Playing, () => {
            console.log('Аудиоплеер начал воспроизведение');
        });
        audioPlayer.on(AudioPlayerStatus.Buffering, () => {
            console.log('Аудиоплеер буферизует');
        });
        audioPlayer.on(AudioPlayerStatus.Idle, async () => {
            console.log('Трек закончен, перехожу к следующему');
            musicQueue.shift();
            if (musicQueue.length > 0) {
                playSong(musicQueue[0]);
            } else {
                isPlaying = false;
                console.log('Очередь пуста, останавливаю воспроизведение');
            }
        });
        audioPlayer.on('error', error => {
            logError(error);
            console.error('Ошибка аудиоплеера:', error.message);
            const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
            if (generalChannel) {
                generalChannel.send({
                    embeds: [new EmbedBuilder()
                        .setColor('#FF0000')
                        .setDescription('Ошибка воспроизведения, братан! Пропускаю трек.')]
                });
            }
            musicQueue.shift();
            if (musicQueue.length > 0) {
                playSong(musicQueue[0]);
            } else {
                isPlaying = false;
            }
        });

        // Периодическая проверка соединения
        setInterval(() => {
            if (isPlaying && connection.state.status !== 'ready') {
                console.log('Соединение потеряно, переподключаюсь');
                connection.destroy();
                connection = joinVoiceChannel({
                    channelId: MUSIC_CHANNEL_ID,
                    guildId: GUILD_ID,
                    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
                });
                connection.subscribe(audioPlayer);
            }
        }, 30000);
    } catch (error) {
        logError(error);
        console.error('Ошибка при инициализации музыки:', error.message);
    }
}

async function playSong(songUrl) {
    try {
        const voiceChannel = client.channels.cache.get(MUSIC_CHANNEL_ID);
        if (!voiceChannel) {
            console.error('Музыкальный канал не найден!');
            return;
        }
        console.log(`Подключаюсь к каналу: ${voiceChannel.name} (${MUSIC_CHANNEL_ID})`);

        let connection = joinVoiceChannel({
            channelId: MUSIC_CHANNEL_ID,
            guildId: GUILD_ID,
            adapterCreator: voiceChannel.guild.voiceAdapterCreator,
        });

        if (connection.state.status !== 'ready') {
            console.log('Переподключаюсь к каналу');
            connection.destroy();
            connection = joinVoiceChannel({
                channelId: MUSIC_CHANNEL_ID,
                guildId: GUILD_ID,
                adapterCreator: voiceChannel.guild.voiceAdapterCreator,
            });
        }
        console.log('Подключение к голосовому каналу установлено');

        // Пробуем стрим через yt-dlp (приоритет)
        let stream;
        try {
            console.log(`Пробую стрим через yt-dlp: ${songUrl}`);
            stream = await ytdlp.execStream(songUrl, {
                quality: 'highestaudio',
                timeout: 30000
            });
            console.log(`Начинаю стрим через yt-dlp: ${songUrl}`);
        } catch (ytDlpError) {
            console.warn('yt-dlp не сработал, пробую @distube/ytdl-core:', ytDlpError.message);
            try {
                stream = ytdl(songUrl, {
                    filter: 'audioonly',
                    quality: 'highestaudio',
                    ffmpegPath: FFMPEG_PATH,
                    requestOptions: { timeout: 30000 }
                });
                console.log(`Начинаю стрим через @distube/ytdl-core: ${songUrl}`);
            } catch (ytdlError) {
                console.error('@distube/ytdl-core тоже не сработал, пробую play-dl:', ytdlError.message);
                try {
                    await playdl.setToken({ youtube: { cookie: '' } }); // Если есть YouTube cookies, вставь их
                    stream = await playdl.stream(songUrl, { quality: 2 });
                    console.log(`Начинаю стрим через play-dl: ${songUrl}`);
                } catch (playDlError) {
                    console.error('play-dl тоже не сработал:', playDlError.message);
                    throw playDlError;
                }
            }
        }

        const resource = createAudioResource(stream);
        console.log('Аудиоресурс создан:', {
            playbackDuration: resource.playbackDuration,
            started: resource.started,
            silencePaddingFrames: resource.silencePaddingFrames
        });
        audioPlayer.play(resource);
        connection.subscribe(audioPlayer);
        isPlaying = true;
        console.log('Воспроизведение начато');
    } catch (error) {
        logError(error);
        console.error('Ошибка в playSong:', error.message);
        const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
        if (generalChannel) {
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Ошибка воспроизведения, братан! Попробуй другой трек.');
            await generalChannel.send({ embeds: [errorEmbed] });
        }
        musicQueue.shift();
        if (musicQueue.length > 0) {
            playSong(musicQueue[0]);
        } else {
            isPlaying = false;
        }
    }
}

client.on('messageCreate', async message => {
    if (message.author.bot) return;

    if (!message.member.roles.cache.has(BANNED_ROLE_ID)) {
        const userId = message.author.id;
        const userRpg = rpgData.get(userId) || { messages: 0, level: 1, voiceTime: 0 };
        userRpg.messages += 1;
        userRpg.level = Math.floor(userRpg.messages / 50) + 1;
        rpgData.set(userId, userRpg);
        saveData();
    }

    if (message.member && message.member.roles.cache.has(BANNED_ROLE_ID)) {
        await message.delete();
        const bannedEmbed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription(`<@${message.author.id}>, ты забанен! Жалуйся админам, кожаный мешок!`);
        await message.channel.send({ embeds: [bannedEmbed] });

        const attempts = (bannedMessageAttempts.get(message.author.id) || 0) + 1;
        bannedMessageAttempts.set(message.author.id, attempts);
        saveData();

        if (attempts === 2) {
            try {
                await message.member.timeout(10 * 60 * 1000);
                const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
                if (generalChannel) {
                    const muteEmbed = new EmbedBuilder()
                        .setColor('#FFA500')
                        .setDescription(`<@${message.author.id}> я тебя предупреждал. Отдохни 10 минут. В след раз на сутки.`);
                    await generalChannel.send({ embeds: [muteEmbed] });
                }
                bannedMessageAttempts.delete(message.author.id);
                saveData();
            } catch (error) {
                logError(error);
            }
        }
        return;
    }

    if (!message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const command = args.shift().toLowerCase();
    const member = message.member;

    if (command === 'команды') {
        const helpEmbed = new EmbedBuilder()
            .setColor('#00FF00')
            .setTitle(`${BOT_NAME} — я обновлен! Версия 0.5 в деле!`)
            .setDescription(
                'Список команд для кожаных мешков:\n' +
                '.помощь — этот список\n' +
                '.бан @юзер — молот правосудия\n' +
                '.кик @юзер — выгнать из голосового\n' +
                '.инфо [@юзер] — шпионская инфа\n' +
                '.ботинфо — про меня, легенду\n' +
                '.мут @юзер [время] — заткнуть юзера\n' +
                '.размут @юзер — снять мут\n' +
                '.разбан @юзер — снять бан\n' +
                '.пред @юзер — выдать предупреждение\n' +
                '.ролплей — твоя РПГ-статистика\n' +
                '.музыка [запрос] — поиск и воспроизведение музыки\n' +
                '.пропустить — пропустить текущий трек\n' +
                '.стоп — остановить музыку\n' +
                '.очередь — показать очередь треков'
            )
            .setFooter({ text: 'Пиши, если что!' })
            .setTimestamp();
        await message.channel.send({ embeds: [helpEmbed] });
    }

    if (command === 'ролплей') {
        const userId = message.author.id;
        const userRpg = rpgData.get(userId) || { messages: 0, level: 1, voiceTime: 0 };
        const rank = getRank(userRpg.level);
        const voiceTimeHours = (userRpg.voiceTime / 3600000).toFixed(2);

        const rpgEmbed = new EmbedBuilder()
            .setColor('#00BFFF')
            .setTitle(`Статы ${message.author.tag}`)
            .setDescription(
                `📬 Сообщений: ${userRpg.messages}\n` +
                `⭐ Уровень: ${userRpg.level}\n` +
                `🏅 Ранг: ${rank}\n` +
                `🎙 Время в голосе: ${voiceTimeHours} часов`
            )
            .setThumbnail(message.author.displayAvatarURL())
            .setTimestamp();
        await message.channel.send({ embeds: [rpgEmbed] });
    }

    if (command === 'бан') {
        if (!member.permissions.has(PermissionFlagsBits.ManageRoles)) {
            const noPermsEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Не твой уровень, дорогой!');
            await message.channel.send({ embeds: [noPermsEmbed] });
            return;
        }
        const user = message.mentions.users.first();
        if (!user) {
            const noUserEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Укажи юзера, братан!');
            await message.channel.send({ embeds: [noUserEmbed] });
            return;
        }
        try {
            const target = await message.guild.members.fetch(user.id);
            if (target.roles.cache.has(BANNED_ROLE_ID)) {
                const alreadyBannedEmbed = new EmbedBuilder()
                    .setColor('#FFA500')
                    .setDescription(`Юзер **${user.tag}** уже забанен, братан!`);
                await message.channel.send({ embeds: [alreadyBannedEmbed] });
                return;
            }
            const userRoles = target.roles.cache
                .filter(role => role.id !== message.guild.id)
                .map(role => role.id);
            bannedUserRoles.set(user.id, userRoles);
            await target.roles.set([BANNED_ROLE_ID]);
            saveData();
            const banEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setTitle('МОЛОТ ПРАВОСУДИЯ')
                .setDescription(`Юзер **${user.tag}** забанен! Теперь он бесполезный кожаный мешок.`)
                .setTimestamp();
            await message.channel.send({ embeds: [banEmbed] });
        } catch (error) {
            logError(error);
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Не смог забанить, что-то сломалось.');
            await message.channel.send({ embeds: [errorEmbed] });
        }
    }

    if (command === 'кик') {
        if (!member.permissions.has(PermissionFlagsBits.MoveMembers)) {
            const noPermsEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Не твой уровень, дорогой!');
            await message.channel.send({ embeds: [noPermsEmbed] });
            return;
        }
        const user = message.mentions.users.first();
        if (!user) {
            const noUserEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Укажи юзера, братан!');
            await message.channel.send({ embeds: [noUserEmbed] });
            return;
        }
        try {
            const target = await message.guild.members.fetch(user.id);
            if (!target.voice.channelId) {
                const notInVoiceEmbed = new EmbedBuilder()
                    .setColor('#FFA500')
                    .setDescription(`Юзер **${user.tag}** не в голосовом канале, братан!`);
                await message.channel.send({ embeds: [notInVoiceEmbed] });
                return;
            }
            await target.voice.setChannel(null);
            const kickEmbed = new EmbedBuilder()
                .setColor('#FFA500')
                .setTitle('ВЫГНАН ИЗ КАНАЛА!')
                .setDescription(`Юзер **${user.tag}** выкинут из голосового канала!`)
                .setTimestamp();
            await message.channel.send({ embeds: [kickEmbed] });
        } catch (error) {
            logError(error);
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Не смог кикнуть, что-то сломалось.');
            await message.channel.send({ embeds: [errorEmbed] });
        }
    }

    if (command === 'инфо') {
        const user = message.mentions.users.first() || message.author;
        const target = message.guild.members.cache.get(user.id);
        const joined = target.joinedAt.toLocaleDateString();
        const roles = target.roles.cache.map(role => role.name).join(', ').replace('@everyone', '');
        const status = target.presence?.status || 'не в сети';
        const session = sessionData.get(user.id);
        const onlineTime = session ? ((Date.now() - session.startTime) / 3600000).toFixed(2) : '0.00';

        const infoEmbed = new EmbedBuilder()
            .setColor('#00BFFF')
            .setTitle(`Инфа о ${user.tag}`)
            .setDescription(
                `📅 С нами с: ${joined}\n` +
                `🌐 Статус: ${status}\n` +
                `🎭 Роли: ${roles || 'Нет ролей'}\n` +
                `🆔 ID: ${user.id}\n` +
                `⏰ Время онлайн: ${onlineTime} часов`
            )
            .setThumbnail(user.displayAvatarURL())
            .setTimestamp();

        const historyButton = new ButtonBuilder()
            .setCustomId(`history_${user.id}`)
            .setLabel('История посещений')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('📅');

        const row = new ActionRowBuilder().addComponents(historyButton);

        await message.channel.send({ embeds: [infoEmbed], components: [row] });
    }

    if (command === 'ботинфо') {
        const botEmbed = new EmbedBuilder()
            .setColor('#7289DA')
            .setTitle('🔥 Крошка Джои — Экспериментальный Буллинг-Мастер 🔥')
            .setDescription(
                'Ваш хаотически сломанный спутник на этом сервере! Я тут, чтобы держать порядок, ' +
                'унижать кожаных мешков и раздавать хейт с изюминкой. Теперь с музыкой!'
            )
            .addFields(
                { name: '🤖 Кто я', value: 'Бот для хаоса и порядка!', inline: true },
                { name: '👑 Админы', value: 'Секретные боссы', inline: true },
                { name: '💻 Кодер', value: 'Cassandra Kramer', inline: true },
                { name: '📦 Версия', value: '0.5', inline: true }
            )
            .setThumbnail(client.user.displayAvatarURL())
            .setImage('ТУТ ТВОЯ ГИФКА')
            .setFooter({ text: 'Крошка Джои © 2025 | Хаос и порядок', iconURL: client.user.displayAvatarURL() })
            .setTimestamp();

        const changelogButton = new ButtonBuilder()
            .setCustomId('changelog')
            .setLabel('История изменений')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('📖');

        const row = new ActionRowBuilder().addComponents(changelogButton);

        await message.channel.send({ embeds: [botEmbed], components: [row] });
    }

    if (command === 'мут') {
        if (!member.permissions.has(PermissionFlagsBits.MuteMembers)) {
            const noPermsEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Не твой уровень, дорогой!');
            await message.channel.send({ embeds: [noPermsEmbed] });
            return;
        }
        const user = message.mentions.users.first();
        const time = parseInt(args[1]);
        if (!user || !time || isNaN(time)) {
            const invalidEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Укажи юзера и время (в минутах), братан!');
            await message.channel.send({ embeds: [invalidEmbed] });
            return;
        }
        if (![5, 15, 30, 60].includes(time)) {
            const invalidTimeEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Время должно быть 5, 15, 30 или 60 минут!');
            await message.channel.send({ embeds: [invalidTimeEmbed] });
            return;
        }
        try {
            const target = await message.guild.members.fetch(user.id);
            const botMember = await message.guild.members.fetch(client.user.id);
            if (!target.moderatable) {
                const botHighestRole = botMember.roles.highest;
                const targetHighestRole = target.roles.highest;
                let errorMessage = 'Я не могу замутить этого юзера, у меня нет прав!';
                if (botHighestRole.position <= targetHighestRole.position) {
                    errorMessage = `Моя роль (**${botHighestRole.name}**) ниже или равна роли юзера (**${targetHighestRole.name}**)! Подними мою роль выше!`;
                }
                const errorEmbed = new EmbedBuilder().setColor('#FF0000').setDescription(errorMessage);
                await message.channel.send({ embeds: [errorEmbed] });
                return;
            }
            await target.timeout(time * 60 * 1000);
            const muteEmbed = new EmbedBuilder()
                .setColor('#FFD700')
                .setTitle('ЗАТКНУТ!')
                .setDescription(`Юзер **${user.tag}** замучен на ${time} минут!`)
                .setTimestamp();
            await message.channel.send({ embeds: [muteEmbed] });
        } catch (error) {
            logError(error);
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Не смог замутить, что-то сломалось.');
            await message.channel.send({ embeds: [errorEmbed] });
        }
    }

    if (command === 'размут') {
        if (!member.permissions.has(PermissionFlagsBits.MuteMembers)) {
            const noPermsEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Не твой уровень, дорогой!');
            await message.channel.send({ embeds: [noPermsEmbed] });
            return;
        }
        const user = message.mentions.users.first();
        if (!user) {
            const noUserEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Укажи юзера, братан!');
            await message.channel.send({ embeds: [noUserEmbed] });
            return;
        }
        try {
            const target = await message.guild.members.fetch(user.id);
            await target.timeout(null);
            const unmuteEmbed = new EmbedBuilder()
                .setColor('#00FF00')
                .setTitle('СВОБОДА!')
                .setDescription(`Юзер **${user.tag}** снова может трепаться!`)
                .setTimestamp();
            await message.channel.send({ embeds: [unmuteEmbed] });
        } catch (error) {
            logError(error);
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Не смог размуть, что-то сломалось.');
            await message.channel.send({ embeds: [errorEmbed] });
        }
    }

    if (command === 'разбан') {
        if (!member.permissions.has(PermissionFlagsBits.ManageRoles)) {
            const noPermsEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Не твой уровень, дорогой!');
            await message.channel.send({ embeds: [noPermsEmbed] });
            return;
        }
        const user = message.mentions.users.first();
        if (!user) {
            const noUserEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Укажи юзера, братан!');
            await message.channel.send({ embeds: [noUserEmbed] });
            return;
        }
        try {
            const target = await message.guild.members.fetch(user.id);
            if (!target.roles.cache.has(BANNED_ROLE_ID)) {
                const notBannedEmbed = new EmbedBuilder()
                    .setColor('#FFA500')
                    .setDescription(`Юзер **${user.tag}** не забанен, братан!`);
                await message.channel.send({ embeds: [notBannedEmbed] });
                return;
            }
            const savedRoles = bannedUserRoles.get(user.id) || [];
            await target.roles.set(savedRoles);
            bannedUserRoles.delete(user.id);
            bannedMessageAttempts.delete(user.id);
            saveData();
            const unbanEmbed = new EmbedBuilder()
                .setColor('#00FF00')
                .setTitle('АМНИСТИЯ!')
                .setDescription(`Юзер **${user.tag}** разбанен! Роли восстановлены, кожаный мешок!`)
                .setTimestamp();
            await message.channel.send({ embeds: [unbanEmbed] });
        } catch (error) {
            logError(error);
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Не смог разбанить, что-то сломалось.');
            await message.channel.send({ embeds: [errorEmbed] });
        }
    }

    if (command === 'пред') {
        if (!member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            const noPermsEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Не твой уровень, дорогой!');
            await message.channel.send({ embeds: [noPermsEmbed] });
            return;
        }
        const user = message.mentions.users.first();
        if (!user) {
            const noUserEmbed = new EmbedBuilder().setColor('#FF0000').setDescription('Укажи юзера, братан!');
            await message.channel.send({ embeds: [noUserEmbed] });
            return;
        }
        try {
            const target = await message.guild.members.fetch(user.id);
            const warnCount = (warns.get(user.id) || 0) + 1;
            warns.set(user.id, warnCount);
            saveData();

            let warnEmbed;
            if (warnCount === 1) {
                warnEmbed = new EmbedBuilder()
                    .setColor('#FFFF00')
                    .setTitle('ПРЕДУПРЕЖДЕНИЕ!')
                    .setDescription(`Юзер **${user.tag}** получил 1-е предупреждение. Пока просто следим.`)
                    .setTimestamp();
            } else if (warnCount === 2) {
                await target.timeout(15 * 60 * 1000);
                warnEmbed = new EmbedBuilder()
                    .setColor('#FFA500')
                    .setTitle('ВТОРОЙ ПРЕД!')
                    .setDescription(`Юзер **${user.tag}** получил 2-е предупреждение. Мут на 15 минут!`)
                    .setTimestamp();
            } else if (warnCount >= 3) {
                const userRoles = target.roles.cache
                    .filter(role => role.id !== message.guild.id)
                    .map(role => role.id);
                bannedUserRoles.set(user.id, userRoles);
                await target.roles.set([BANNED_ROLE_ID]);
                warns.delete(user.id);
                saveData();
                warnEmbed = new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('ТРЕТИЙ ПРЕД — БАН!')
                    .setDescription(`Юзер **${user.tag}** получил 3-е предупреждение. Забанен!`)
                    .setTimestamp();
            }
            await message.channel.send({ embeds: [warnEmbed] });
        } catch (error) {
            logError(error);
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Не смог выдать пред, что-то сломалось.');
            await message.channel.send({ embeds: [errorEmbed] });
        }
    }

    if (command === 'музыка') {
        const query = args.join(' ');
        if (!query) {
            const noQueryEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Укажи жанр, исполнителя или название трека, братан!');
            await message.channel.send({ embeds: [noQueryEmbed] });
            return;
        }
    
        if (!message.member.voice.channel) {
            const noVoiceEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Зайди в голосовой канал, кожаный мешок!');
            await message.channel.send({ embeds: [noVoiceEmbed] });
            return;
        }
    
        if (musicQueue.length >= 50) {
            const queueFullEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Очередь переполнена, братан! Максимум 50 треков.');
            await message.channel.send({ embeds: [queueFullEmbed] });
            return;
        }
    
        try {
            const searchResponse = await youtube.search.list({
                part: 'snippet',
                q: query,
                maxResults: 1,
                type: 'video',
            });
    
            const video = searchResponse.data.items[0];
            if (!video) {
                const noResultsEmbed = new EmbedBuilder()
                    .setColor('#FF0000')
                    .setDescription('Треки не найдены, братан!');
                await message.channel.send({ embeds: [noResultsEmbed] });
                return;
            }
    
            const videoUrl = `https://www.youtube.com/watch?v=${video.id.videoId}`;
            const videoTitle = video.snippet.title;
            console.log(`Найден трек: ${videoTitle} (${videoUrl})`);
    
            // Проверяем, доступно ли видео
            try {
                await ytdl.getInfo(videoUrl);
                console.log(`Видео проверено: ${videoTitle}`);
            } catch (error) {
                console.warn('Видео недоступно через @distube/ytdl-core, пробую yt-dlp:', error.message);
                try {
                    const testStream = await ytdlp.execStream(videoUrl, { quality: 'highestaudio', timeout: 10000 });
                    testStream.destroy(); // Закрываем тестовый поток
                    console.log(`Видео доступно через yt-dlp: ${videoTitle}`);
                } catch (ytDlpError) {
                    console.error('Видео недоступно:', ytDlpError.message);
                    const errorEmbed = new EmbedBuilder()
                        .setColor('#FF0000')
                        .setDescription('Это видео недоступно, братан! Попробуй другой запрос.');
                    await message.channel.send({ embeds: [errorEmbed] });
                    return;
                }
            }
    
            musicQueue.push(videoUrl);
            console.log('Добавляю в очередь:', videoUrl);
            const musicEmbed = new EmbedBuilder()
                .setColor('#00FF00')
                .setDescription(`Трек "${videoTitle}" добавлен в очередь!`);
            await message.channel.send({ embeds: [musicEmbed] });
    
            console.log('Текущая очередь:', musicQueue);
            if (!isPlaying && musicQueue.length === 1) {
                playSong(musicQueue[0]);
            }
        } catch (error) {
            logError(error);
            console.error('Ошибка при поиске трека:', error.message);
            const errorEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Не смог найти трек, что-то сломалось.');
            await message.channel.send({ embeds: [errorEmbed] });
        }
    }

    if (command === 'пропустить') {
        if (!message.member.voice.channel) {
            const noVoiceEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Зайди в голосовой канал, кожаный мешок!');
            await message.channel.send({ embeds: [noVoiceEmbed] });
            return;
        }

        musicQueue.shift();
        if (musicQueue.length > 0) {
            playSong(musicQueue[0]);
        } else {
            isPlaying = false;
            audioPlayer.stop();
        }
        const skipEmbed = new EmbedBuilder()
            .setColor('#00FF00')
            .setDescription('Трек пропущен, братан!');
        await message.channel.send({ embeds: [skipEmbed] });
    }

    if (command === 'стоп') {
        if (!message.member.voice.channel) {
            const noVoiceEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription('Зайди в голосовой канал, кожаный мешок!');
            await message.channel.send({ embeds: [noVoiceEmbed] });
            return;
        }

        musicQueue.length = 0;
        isPlaying = false;
        audioPlayer.stop();
        const stopEmbed = new EmbedBuilder()
            .setColor('#FF0000')
            .setDescription('Музыка остановлена, кожаный мешок!');
        await message.channel.send({ embeds: [stopEmbed] });
    }

    if (command === 'очередь') {
        const queueList = musicQueue.length > 0
            ? musicQueue.map((url, i) => `${i + 1}. ${url}`).join('\n')
            : 'Очередь пуста, братан!';
        const queueEmbed = new EmbedBuilder()
            .setColor('#00BFFF')
            .setDescription(`**Очередь:**\n${queueList}`);
        await message.channel.send({ embeds: [queueEmbed] });
    }
});

client.on('interactionCreate', async interaction => {
    if (interaction.isButton() && interaction.customId === 'changelog') {
        const changelogEmbed = new EmbedBuilder()
            .setColor('#00BFFF')
            .setTitle('📜 История изменений Крошки Джои')
            .setDescription(
                'Крошка Джои — сломанный бот для хаоса и порядка! Вот его путь:\n\n' +
                '⚡ Версия 0.1 — Рождение легенды\n' +
                '- Команды: /help, /ban, /kick, /say\n' +
                '- Дерзкий вайб и анонимность\n' +
                '- База на Discord.js\n\n' +
                '🔥 Версия 0.2 — Уровень поднят\n' +
                '- /info — шпионская инфа о юзерах\n' +
                '- /botinfo — визитка с GIF’ом\n' +
                '- Оптимизация бота\n' +
                '- Embeds для всех команд\n\n' +
                '💥 Версия 0.3 — Хаос на максимум\n' +
                '- /mute, /unmute, /unban, /warn\n' +
                '- Роль "Забанен" с сохранением ролей\n' +
                '- АФК за 5 минут молчания\n' +
                '- Приветствия новичкам и ежедневно\n\n' +
                '🌟 Версия 0.4 — Точка хаоса\n' +
                '- Руссификация всех команд\n' +
                '- Убраны слеш-команды, всё через точку\n' +
                '- .ботинфо с кнопкой changelog\n' +
                '- Переработка функций .бан и .кик\n' +
                '- Оптимизация бота\n\n' +
                '🛠 Патч 0.4.1 — Сломанный патч\n' +
                '- Логи ошибок в DM\n' +
                '- Все сообщения бота имеют embeds\n' +
                '- Защита от ошибок DRM\n\n' +
                '🚀 Патч 0.4.2 — Хаос ошибок\n' +
                '- Вырезанная бесполезная команда\n' +
                '- Исправлено выравнивание текста\n' +
                '- Changelog и запуск — ровные столбцы\n\n' +
                '🛠 Хотфикс 0.4.3 — Крашфикс\n' +
                '- Заменена секция client.on(interactionCreate)\n' +
                '- Убрана проблемная проверка interaction.message.reference\n' +
                '- Добавлены эфемерные ответы\n\n' +
                '🎮 Версия 0.5 — РПГ и музыка\n' +
                '- РПГ: уровни, ранги, время в голосе (.ролплей)\n' +
                '- Обновлена .инфо: время онлайн, история посещений\n' +
                '- Музыка через YouTube API: .музыка, .пропустить, .стоп, .очередь\n' +
                '- Обновленная память бота\n' +
                '- Логи ошибок в error.log\n' +
                'Крошка Джои © 2025 | Код от Cassandra Kramer'
            )
            .setFooter({ text: 'Крошка Джои © 2025', iconURL: client.user.displayAvatarURL() })
            .setTimestamp();

        await interaction.reply({ embeds: [changelogEmbed], ephemeral: true });
    }

    if (interaction.isButton() && interaction.customId.startsWith('history_')) {
        const userId = interaction.customId.split('_')[1];
        const user = await client.users.fetch(userId);
        const history = visitHistory.get(userId) || [];

        let description = history.length > 0
            ? history.slice(-10).map((entry, i) => 
                `${i + 1}. Вход: ${new Date(entry.start).toLocaleString()} | Выход: ${new Date(entry.end).toLocaleString()} | Длительность: ${((entry.end - entry.start) / 3600000).toFixed(2)} ч`
            ).join('\n')
            : 'Нет записей о посещениях.';

        const historyEmbed = new EmbedBuilder()
            .setColor('#00BFFF')
            .setTitle(`История посещений ${user.tag}`)
            .setDescription(description)
            .setTimestamp();

        await interaction.reply({ embeds: [historyEmbed], ephemeral: true });
    }

    if (interaction.isCommand() && interaction.commandName === 'audite') {
        if (!CREATOR_IDS.includes(interaction.user.id)) {
            try {
                await interaction.user.send({
                    embeds: [new EmbedBuilder()
                        .setColor('#FF0000')
                        .setDescription('Эта функция в разработке и только для админов, кожаный мешок!')]
                });
                await interaction.reply({ content: 'Проверь DM!', ephemeral: true });
            } catch (error) {
                logError(error);
                await interaction.reply({ content: 'Не могу написать в DM, открой их!', ephemeral: true });
            }
            return;
        }

        const text = interaction.options.getString('текст');
        const messageId = interaction.options.getString('message_id');

        try {
            const sayEmbed = new EmbedBuilder()
                .setColor('#00BFFF')
                .setTitle('📢 Крошка Джои вещает!')
                .setDescription(text)
                .setFooter({ text: 'Крошка Джои © 2025', iconURL: client.user.displayAvatarURL() })
                .setTimestamp();

            if (messageId) {
                try {
                    const targetMessage = await interaction.channel.messages.fetch(messageId);
                    await targetMessage.reply({ embeds: [sayEmbed], allowedMentions: { repliedUser: false } });
                } catch (error) {
                    await interaction.user.send({
                        embeds: [new EmbedBuilder()
                            .setColor('#FF0000')
                            .setDescription('Неверный ID сообщения, братан!')]
                    });
                    await interaction.reply({ content: 'Проверь DM!', ephemeral: true });
                    return;
                }
            } else {
                await interaction.channel.send({ embeds: [sayEmbed] });
            }

            await interaction.user.send({
                embeds: [new EmbedBuilder()
                    .setColor('#00FF00')
                    .setDescription('Сообщение отправлено, босс!')]
            });
            await interaction.reply({ content: 'Проверь DM!', ephemeral: true });
        } catch (error) {
            try {
                await interaction.user.send({
                    embeds: [new EmbedBuilder()
                        .setColor('#FF0000')
                        .setDescription('Не смог отправить сообщение, что-то сломалось.')]
                });
                await interaction.reply({ content: 'Проверь DM!', ephemeral: true });
            } catch (dmError) {
                logError(dmError);
                await interaction.reply({ content: 'Не могу написать в DM, открой их!', ephemeral: true });
            }
            logError(error);
        }
    }
});

client.on('voiceStateUpdate', async (oldState, newState) => {
    const member = newState.member;
    if (!member) return;

    if (newState.channelId && newState.channelId !== AFK_CHANNEL_ID) {
        sessionData.set(member.id, { startTime: Date.now(), voice: true });
    } else if (oldState.channelId && !newState.channelId) {
        const session = sessionData.get(member.id);
        if (session && session.voice) {
            const userRpg = rpgData.get(member.id) || { messages: 0, level: 1, voiceTime: 0 };
            userRpg.voiceTime += Date.now() - session.startTime;
            rpgData.set(member.id, userRpg);
            sessionData.delete(member.id);
            saveData();
        }
    }

    if (newState.channelId && !oldState.channelId) {
        sessionData.set(member.id, { startTime: Date.now(), voice: !!newState.channelId });
    } else if (!newState.channelId && oldState.channelId) {
        const session = sessionData.get(member.id);
        if (session) {
            const history = visitHistory.get(member.id) || [];
            history.push({ start: session.startTime, end: Date.now() });
            if (history.length > 50) history.shift();
            visitHistory.set(member.id, history);
            sessionData.delete(member.id);
            saveData();
        }
    }

    if (!member || !newState.channelId || newState.channelId === AFK_CHANNEL_ID) return;

    if (member.roles.cache.has(BANNED_ROLE_ID) && newState.channelId) {
        await member.voice.setChannel(null);
        const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
        if (generalChannel) {
            const bannedEmbed = new EmbedBuilder()
                .setColor('#FF0000')
                .setDescription(`**${member.user.tag}**, ты забанен! Жалуйся админам, кожаный мешок!`);
            await generalChannel.send({ embeds: [bannedEmbed] });
        }
    }

    const afkTimeoutDuration = 5 * 60 * 1000;

    if (newState.selfMute) {
        if (!afkTimeouts.has(member.id)) {
            const timeout = setTimeout(async () => {
                try {
                    if (member.voice.channelId && member.voice.channelId !== AFK_CHANNEL_ID) {
                        await member.voice.setChannel(AFK_CHANNEL_ID);
                        const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
                        if (generalChannel) {
                            const afkEmbed = new EmbedBuilder()
                                .setColor('#808080')
                                .setDescription(`**${member.user.tag}** перенесён в **АФК** — молчал 5+ минут!`);
                            await generalChannel.send({ embeds: [afkEmbed] });
                        }
                    }
                    afkTimeouts.delete(member.id);
                } catch (error) {
                    logError(error);
                }
            }, afkTimeoutDuration);
            afkTimeouts.set(member.id, timeout);
        }
    } else {
        if (afkTimeouts.has(member.id)) {
            clearTimeout(afkTimeouts.get(member.id));
            afkTimeouts.delete(member.id);
        }
    }

    if (!newState.channelId && afkTimeouts.has(member.id)) {
        clearTimeout(afkTimeouts.get(member.id));
        afkTimeouts.delete(member.id);
    }
});

client.on('guildMemberAdd', member => {
    const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
    if (generalChannel) {
        const welcomeEmbed = new EmbedBuilder()
            .setColor('#00FF00')
            .setTitle('Новый кожаный мешок!')
            .setDescription(`Добро пожаловать, **${member.user.tag}**! Не беси Крошку Джои, и будешь жить спокойно.`)
            .setThumbnail(member.user.displayAvatarURL())
            .setTimestamp();
        generalChannel.send({ embeds: [welcomeEmbed] });
    }
});

function startDailyGreeting() {
    setInterval(() => {
        const generalChannel = client.channels.cache.get(GENERAL_CHANNEL_ID);
        if (generalChannel) {
            const dailyEmbed = new EmbedBuilder()
                .setColor('#FFD700')
                .setTitle('Крошка Джои приветствует всех!')
                .setDescription('Всем @everyone доброе утро, кожаные мешки! Ведите себя хорошо, или я вас найду.')
                .setTimestamp();
            generalChannel.send({ embeds: [dailyEmbed] });
        }
    }, 24 * 60 * 60 * 1000);
}

function getRank(level) {
    if (level >= 50) return 'Мудрец';
    if (level >= 30) return 'Гуру';
    if (level >= 20) return 'Ветеран';
    if (level >= 10) return 'Человек';
    if (level >= 5) return 'Лысая обезьяна';
    return 'Кожанный мешок';
}

client.login('БЛА-БЛА-БЛА-БЛА-БЛА-БЛА'); // Замени на свой токен бота
