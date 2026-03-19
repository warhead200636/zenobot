const express = require('express');
const { Client, GatewayIntentBits, EmbedBuilder, PermissionsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, AttachmentBuilder, StringSelectMenuBuilder } = require('discord.js');
const axios = require('axios');
const Canvas = require('canvas');
const path = require('path');
const app = express();

app.use(express.static('public'));
app.use(express.json());

// --- CONFIGURATION DASHBOARD ---
const CLIENT_ID = '1479860435531337800'; 
const CLIENT_SECRET = '3ceTQkV8UibJYez_aRFwOReUct8TquLt'; 
const REDIRECT_URI = 'http://localhost:3000/callback';
const SUPPORT_GUILD_ID = '1472331816227831984'; 

let client;
let prefix = "!";
let ownerId = null; // Détecté automatiquement au login
let welcomeChannelId = null; 
let leaveChannelId = null;
let snipes = new Map();
let tempConfig = new Map();
let antiRaid = { pub: false, link: false, token: false, raid: false, spam: false };

// --- ROUTES WEB ---
app.get('/login', (req, res) => {
    const url = `https://discord.com/api/oauth2/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code&scope=identify%20guilds`;
    res.redirect(url);
});

app.get('/callback', async (req, res) => {
    const code = req.query.code;
    if (!code) return res.redirect('/?error=no_code');
    try {
        const response = await axios.post('https://discord.com/api/oauth2/token', new URLSearchParams({
            client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code: code,
            grant_type: 'authorization_code', redirect_uri: REDIRECT_URI,
        }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        const accessToken = response.data.access_token;
        const guilds = await axios.get('https://discord.com/api/users/@me/guilds', { headers: { Authorization: `Bearer ${accessToken}` } });
        const isMember = guilds.data.some(g => g.id === SUPPORT_GUILD_ID);
        if (isMember) res.redirect('/?auth=success'); 
        else res.redirect('/?error=not_in_guild'); 
    } catch (err) { res.redirect('/?error=failed'); }
});

// --- DÉMARRAGE DU BOT ---
app.post('/login-bot', async (req, res) => {
    const token = req.body.token;
    client = new Client({ intents: [Object.keys(GatewayIntentBits)] });

    try {
        await client.login(token);
        
        // Détection de l'Owner
        const application = await client.application.fetch();
        ownerId = application.owner.id;
        console.log(`✅ Bot en ligne : ${client.user.tag} | 👑 Owner : ${ownerId}`);

        client.on('messageCreate', async (message) => {
            if (message.author.bot) return;

            // --- AUTO-MODERATION ---
            if (antiRaid.pub || antiRaid.link) {
                const linkReg = /(https?:\/\/)?(www\.)?(discord\.(gg|io|me|li)|discordapp\.com\/invite)\/.+/g;
                if (linkReg.test(message.content) && !message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
                    await message.delete();
                    return message.channel.send(`🚫 ${message.author}, les liens/pubs sont interdits ici !`);
                }
            }

            if (!message.content.startsWith(prefix)) return;
            const args = message.content.slice(prefix.length).trim().split(/ +/);
            const command = args.shift().toLowerCase();

            // --- COMMANDES HELP ---
            if (command === 'help') {
                const embed = new EmbedBuilder()
                    .setTitle("📚 Menu d'Aide")
                    .setDescription("Choisissez une catégorie ci-dessous pour voir les commandes.")
                    .setColor("#5865f2");

                const menu = new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder().setCustomId('help_menu').setPlaceholder('Sélectionnez une catégorie...').addOptions(
                        { label: 'Modération', value: 'mod', emoji: '🛡️', description: 'Ban, Kick, Mute, Clear...' },
                        { label: 'Configuration', value: 'conf', emoji: '⚙️', description: 'Prefix, Welcome, Tickets...' },
                        { label: 'Anti-Raid', value: 'raid', emoji: '🚫', description: 'Anti-Pub, Anti-Lien...' },
                        { label: 'Owner', value: 'owner', emoji: '👑', description: 'Commandes réservées au créateur.' }
                    )
                );
                message.channel.send({ embeds: [embed], components: [menu] });
            }

            // --- MODÉRATION ---
            if (command === 'ban') {
                if (!message.member.permissions.has(PermissionsBitField.Flags.BanMembers)) return;
                const user = message.mentions.members.first();
                if (user) user.ban().then(() => message.reply("🔨 Banni !"));
            }

            if (command === 'mute') {
                if (!message.member.permissions.has(PermissionsBitField.Flags.ManageRoles)) return;
                const user = message.mentions.members.first();
                let role = message.guild.roles.cache.find(r => r.name === "Muted");
                if (!role) role = await message.guild.roles.create({ name: 'Muted', permissions: [] });
                user.roles.add(role);
                message.reply("🔇 Utilisateur mute.");
            }

            if (command === 'clear') {
                if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) return;
                const amount = parseInt(args[0]) || 10;
                message.channel.bulkDelete(amount + 1);
            }

            if (command === 'snipe') {
                const msg = snipes.get(message.channel.id);
                if (!msg) return message.reply("Rien à snipe.");
                message.reply(`**${msg.author}** : ${msg.content}`);
            }

            // --- CONFIGURATION ---
            if (command === 'setwelcome') {
                welcomeChannelId = message.mentions.channels.first()?.id;
                message.reply("✅ Salon bienvenue configuré.");
            }
            if (command === 'setticket') {
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('conf_support').setLabel('Add Support').setStyle(ButtonStyle.Primary),
                    new ButtonBuilder().setCustomId('conf_save').setLabel('Publier').setStyle(ButtonStyle.Success)
                );
                message.channel.send({ content: "Config Tickets :", components: [row] });
            }

            // --- OWNER COMMANDS ---
            if (command === 'status') {
                if (message.author.id !== ownerId) return message.reply("❌ Seul l'owner peut faire ça !");
                client.user.setActivity(args.join(" "));
                message.reply("✅ Statut mis à jour.");
            }
            
            if (command === 'stop') {
                if (message.author.id !== ownerId) return;
                await message.reply("Arrêt en cours...");
                process.exit();
            }

            // --- ANTI-RAID ---
            if (command === 'anti-pub') { antiRaid.pub = !antiRaid.pub; message.reply(`Anti-Pub : ${antiRaid.pub ? '✅' : '❌'}`); }
            if (command === 'anti-lien') { antiRaid.link = !antiRaid.link; message.reply(`Anti-Lien : ${antiRaid.link ? '✅' : '❌'}`); }
        });

        // --- INTERACTIONS (MENU & TICKETS) ---
        client.on('interactionCreate', async (i) => {
            if (i.isStringSelectMenu() && i.customId === 'help_menu') {
                let d = "";
                if (i.values[0] === 'mod') d = "`ban`, `kick`, `mute`, `unmute`, `clear`, `snipe`, `unban`";
                if (i.values[0] === 'conf') d = "`setprefix`, `setticket`, `setwelcome`, `setdepart`, `say`";
                if (i.values[0] === 'raid') d = "`anti-pub`, `anti-lien`, `anti-token`, `anti-raid`, `anti-spam`";
                if (i.values[0] === 'owner') d = "`status`, `start`, `stop`";
                await i.update({ embeds: [new EmbedBuilder().setTitle("Commandes").setDescription(d).setColor("#5865f2")] });
            }

            if (i.customId === 'close_t') {
                let cat = i.guild.channels.cache.find(c => c.name === "ARCHIVES TICKETS");
                if (!cat) cat = await i.guild.channels.create({ name: 'ARCHIVES TICKETS', type: ChannelType.GuildCategory });
                await i.channel.setParent(cat.id);
                i.reply("🔒 Ticket archivé.");
            }
        });

        // --- SNIPE & BIENVENUE IMAGE ---
        client.on('messageDelete', (m) => snipes.set(m.channel.id, { content: m.content, author: m.author.tag }));

        client.on('guildMemberAdd', async (m) => {
            if (!welcomeChannelId) return;
            const canvas = Canvas.createCanvas(700, 250);
            const ctx = canvas.getContext('2d');
            const bg = await Canvas.loadImage('./welcome-bg.png');
            ctx.drawImage(bg, 0, 0, 700, 250);
            ctx.beginPath(); ctx.arc(125, 125, 100, 0, Math.PI * 2, true); ctx.closePath(); ctx.clip();
            const av = await Canvas.loadImage(m.user.displayAvatarURL({ extension: 'png' }));
            ctx.drawImage(av, 25, 25, 200, 200);
            ctx.restore();
            ctx.font = '50px sans-serif'; ctx.fillStyle = '#ffffff'; ctx.fillText('BIENVENUE', 260, 150);
            const att = new AttachmentBuilder(canvas.toBuffer(), { name: 'w.png' });
            m.guild.channels.cache.get(welcomeChannelId).send({ content: `Bienvenue ${m}`, files: [att] });
        });

        res.json({ success: true, botName: client.user.username });
    } catch (e) { res.json({ success: false, error: "Token invalide" }); }
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'views', 'index.html')));
app.listen(3000, () => console.log("🚀 Connecté : http://localhost:3000"));