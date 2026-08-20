require("dotenv").config();

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('❌ Uncaught Exception:', err);
});

const {
  Client, GatewayIntentBits, ChannelType, PermissionFlagsBits,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, Partials
} = require("discord.js");

const cron = require('node-cron');
const db = require("./db");

const PREFIX = process.env.PREFIX || '+';

const RANKS = db.getRanks();
const CATEGORY_ID = db.getConfig('CATEGORIA_AFOROS');
const JEFATURA_CHANNEL = db.getConfig('CANAL_JEFATURA');
const AVISOS_CHANNEL = db.getConfig('CANAL_AVISOS');
const ASCENSOS_CHANNEL = db.getConfig('CANAL_ASCENSOS');
const DIAS_ALERTA = db.getConfig('DIAS_ALERTA');
const MAX_AVISOS = db.getConfig('MAX_AVISOS_PARA_ASCENSO');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});

client.once("ready", () => {
  console.log(`✅ Bot Gestión conectado como ${client.user.tag}`);
  startCronJobs();
});

function hasJefatura(member) {
  return member.roles.cache.has(RANKS[0].id);
}

function getScoreEmoji(score) {
  if (score >= 80) return '🟢';
  if (score >= 50) return '🟡';
  if (score >= 30) return '🟠';
  return '🔴';
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// === COMANDOS ===

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (!message.guild) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/ +/);
  const cmd = args.shift().toLowerCase();
  const guild = message.guild;

  try {

    // === COMANDOS DE AFOROS ===

    if (cmd === "crearaforos") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura puede usar este comando.");

      const statusMsg = await message.channel.send("🔄 Creando aforos por rangos...");

      try {
        const category = guild.channels.cache.get(CATEGORY_ID);
        if (!category) return statusMsg.edit("❌ No se encontró la categoría de aforos.");

        const existingChannels = guild.channels.cache.filter(c => c.parentId === CATEGORY_ID);
        for (const [, ch] of existingChannels) {
          try { await ch.delete('Recreación de aforos'); } catch {}
        }

        const members = await guild.members.fetch();
        const rankedMembers = members.filter(m => !m.user.bot && db.getHighestRank(m));

        let created = 0;

        for (const rank of RANKS) {
          const rankMembers = rankedMembers.filter(m => {
            const memberRank = db.getHighestRank(m);
            return memberRank && memberRank.id === rank.id;
          });

          if (rankMembers.size === 0) continue;

          for (const [, member] of rankMembers) {
            const channelName = `${rank.emoji}┊${member.displayName}`;
            const overwrites = [
              { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
              { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] },
              { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
            ];
            overwrites.push({ id: RANKS[0].id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] });

            try {
              const ch = await guild.channels.create({
                name: channelName,
                type: ChannelType.GuildText,
                parent: CATEGORY_ID,
                permissionOverwrites: overwrites,
                reason: `Aforo para ${member.displayName}`
              });

              await ch.send(`📋 **Aforo de ${member.displayName}**\n\nUsa \`${PREFIX}asistencia <lo que has hecho hoy>\nEjemplo: ${PREFIX}asistencia Hoy he estado en el operativo de robo, 3 horas en patrulla`);

              db.setAforo(member.id, ch.id, rank.emoji, rank.name);
              created++;
            } catch (e) {
              console.error(`Error creando aforo para ${member.displayName}:`, e.message);
            }
          }
        }

        await statusMsg.edit(`✅ **${created} aforos creados correctamente** por rangos.`);
        db.addAuditLog('Aforos recreados', `${created} aforos creados por rangos`, message.author.id, message.author.tag);

      } catch (e) {
        console.error('Error en crearaforos:', e);
        await statusMsg.edit(`❌ Error: ${e.message}`);
      }
      return;
    }

    if (cmd === "crearaforo") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura puede usar este comando.");
      if (args.length < 2) return message.reply(`Uso: ${PREFIX}crearaforo <id_discord> <nombre>`);

      const targetId = args[0];
      const nombre = args.slice(1).join(' ');

      if (!/^\d{17,20}$/.test(targetId)) return message.reply("❌ ID de Discord inválido.");

      try {
        const member = await guild.members.fetch(targetId);
        const rank = db.getHighestRank(member);
        if (!rank) return message.reply("❌ Este miembro no tiene ningún rango de la org.");

        const category = guild.channels.cache.get(CATEGORY_ID);
        if (!category) return message.reply("❌ No se encontró la categoría de aforos.");

        const existing = db.getAforo(targetId);
        if (existing) {
          const existingCh = guild.channels.cache.get(existing.channelId);
          if (existingCh) {
            try { await existingCh.delete('Recreación de aforo'); } catch {}
          }
        }

        const overwrites = [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] },
          { id: targetId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
        ];
        overwrites.push({ id: RANKS[0].id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] });

        const ch = await guild.channels.create({
          name: `${rank.emoji}┊${nombre}`,
          type: ChannelType.GuildText,
          parent: CATEGORY_ID,
          permissionOverwrites: overwrites,
          reason: `Aforo individual para ${nombre}`
        });

        await ch.send(`📋 **Aforo de ${nombre}**\n\nUsa \`${PREFIX}asistencia <lo que has hecho hoy>\nEjemplo: ${PREFIX}asistencia Hoy he estado en el operativo de robo, 3 horas en patrulla`);

        db.setAforo(targetId, ch.id, rank.emoji, rank.name);

        await message.reply(`✅ Aforo creado: <#${ch.id}>`);
        db.addAuditLog('Aforo individual creado', `Aforo para ${nombre} (${targetId})`, message.author.id, message.author.tag);

      } catch (e) {
        console.error('Error en crearaforo:', e);
        await message.reply(`❌ Error: ${e.message}`);
      }
      return;
    }

    // === COMANDOS DE ASISTENCIA ===

    if (cmd === "asistencia") {
      const aforoData = db.getAforo(message.author.id);
      if (!aforoData) return;

      if (message.channel.id !== aforoData.channelId) return;

      const text = args.join(' ');
      if (!text) return message.reply(`Uso: ${PREFIX}asistencia <lo que has hecho hoy>`).then(m => setTimeout(() => m.delete().catch(() => {}), 5000));

      const hoursMatch = text.match(/(\d+)\s*h(oras?)?/i);
      const hours = hoursMatch ? parseInt(hoursMatch[1]) : 0;

      const operativeMatch = text.match(/operativo\s+(.+?)(?:\.|,|$)/i);
      const operative = operativeMatch ? operativeMatch[1].trim() : '';

      const activity = db.logActivity(message.author.id, text, hours, operative);

      const embed = new EmbedBuilder()
        .setColor(0x2ecc71)
        .setTitle('✅ Asistencia Registrada')
        .setDescription(`📅 **${formatDate(new Date().toISOString())}**\n\n📝 ${text}`)
        .addFields(
          { name: '📊 Score', value: `${getScoreEmoji(activity.totalScore)} ${activity.totalScore}/100`, inline: true },
          { name: '🔥 Racha', value: `${activity.streak} días`, inline: true },
          { name: '⏰ Horas hoy', value: `${hours}h`, inline: true }
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] }).then(m => setTimeout(() => m.delete().catch(() => {}), 10000));
      try { await message.delete().catch(() => {}); } catch {}
      return;
    }

    if (cmd === "asistenciahoy") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const members = await guild.members.fetch();
      const rankedMembers = members.filter(m => !m.user.bot && db.getHighestRank(m));

      let activos = [];
      let inactivos = [];

      for (const [, member] of rankedMembers) {
        const todayEntry = db.getTodayActivity(member.id);
        if (todayEntry) {
          activos.push(member);
        } else if (!db.isInactive(member.id)) {
          inactivos.push(member);
        }
      }

      const embed = new EmbedBuilder()
        .setColor(activos.length > 0 ? 0x2ecc71 : 0xe74c3c)
        .setTitle('📋 Asistencia Hoy')
        .setDescription(
          `**✅ Con asistencia (${activos.length}):**\n` +
          (activos.length > 0 ? activos.map(m => `<@${m.id}>`).join(', ') : '*Ninguno*') +
          `\n\n**❌ Sin asistencia (${inactivos.length}):**\n` +
          (inactivos.length > 0 ? inactivos.map(m => `<@${m.id}>`).join(', ') : '*Todos han puesto asistencia*')
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "sinasistencia") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const members = await guild.members.fetch();
      const rankedMembers = members.filter(m => !m.user.bot && db.getHighestRank(m));

      let sinAsistencia = [];

      for (const [, member] of rankedMembers) {
        const todayEntry = db.getTodayActivity(member.id);
        if (!todayEntry && !db.isInactive(member.id) && !hasJefatura(member)) {
          sinAsistencia.push(member);
        }
      }

      if (sinAsistencia.length === 0) return message.reply("✅ Todos los miembros tienen asistencia hoy.");

      const embed = new EmbedBuilder()
        .setColor(0xe74c3c)
        .setTitle('⚠️ Sin Asistencia Hoy')
        .setDescription(sinAsistencia.map(m => `<@${m.id}>`).join('\n'))
        .setFooter({ text: `${sinAsistencia.length} miembros sin asistencia` })
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "verasistencia") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const target = message.mentions.members.first() || (args[0] ? await guild.members.fetch(args[0]).catch(() => null) : null);
      if (!target) return message.reply("❌ Menciona a un miembro o pon su ID.");

      const activity = db.getActivity(target.id);
      const weekActivity = db.getWeekActivity(target.id);
      const rank = db.getHighestRank(target);

      const embed = new EmbedBuilder()
        .setColor(0x3498db)
        .setTitle(`📋 Asistencia de ${target.displayName}`)
        .setDescription(
          `**Rango:** ${rank ? `${rank.emoji} ${rank.name}` : 'Sin rango'}\n` +
          `**Score:** ${getScoreEmoji(activity.totalScore)} ${activity.totalScore}/100\n` +
          `**Racha:** ${activity.streak} días\n` +
          `**Última asistencia:** ${activity.lastEntryDate ? formatDate(activity.lastEntryDate) : 'Nunca'}`
        )
        .setTimestamp();

      if (weekActivity.length > 0) {
        embed.addFields({
          name: '📅 Esta semana',
          value: weekActivity.map(e => {
            const date = formatDate(e.date);
            const hours = e.hours ? `${e.hours}h` : '-';
            const operative = e.operative || '-';
            return `\`${date}\` — ${hours} — ${operative}`;
          }).join('\n')
        });
      } else {
        embed.addFields({ name: '📅 Esta semana', value: '*Sin actividad esta semana*' });
      }

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "ranking") {
      const members = await guild.members.fetch();
      const rankedMembers = members.filter(m => !m.user.bot && db.getHighestRank(m));

      const rankings = [];
      for (const [, member] of rankedMembers) {
        const activity = db.getActivity(member.id);
        const rank = db.getHighestRank(member);
        rankings.push({
          member,
          score: activity.totalScore,
          streak: activity.streak,
          rank
        });
      }

      rankings.sort((a, b) => b.score - a.score);
      const top10 = rankings.slice(0, 10);

      if (top10.length === 0) return message.reply("📊 No hay datos de actividad aún.");

      const medals = ['🥇', '🥈', '🥉'];
      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle('🏆 Ranking de Actividad — Top 10')
        .setDescription(
          top10.map((r, i) => {
            const medal = medals[i] || `**${i + 1}.**`;
            return `${medal} ${r.rank.emoji} <@${r.member.id}> — **${r.score}/100** — 🔥 ${r.streak} días`;
          }).join('\n')
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "stats") {
      const target = message.mentions.members.first() || (args[0] ? await guild.members.fetch(args[0]).catch(() => null) : null);
      if (!target) return message.reply("❌ Menciona a un miembro o pon su ID.");

      const activity = db.getActivity(target.id);
      const rank = db.getHighestRank(target);
      const warnings = db.getActiveWarnings(target.id);
      const inactive = db.isInactive(target.id);

      const embed = new EmbedBuilder()
        .setColor(rank ? parseInt(rank.emoji === '🧡' ? '0xf39c12' : '0x3498db', 16) : 0x95a5a6)
        .setTitle(`📊 Estadísticas de ${target.displayName}`)
        .addFields(
          { name: '🎖️ Rango', value: rank ? `${rank.emoji} ${rank.name}` : 'Sin rango', inline: true },
          { name: '📊 Score', value: `${getScoreEmoji(activity.totalScore)} ${activity.totalScore}/100`, inline: true },
          { name: '🔥 Racha', value: `${activity.streak} días`, inline: true },
          { name: '⚠️ Avisos', value: `${warnings.length}/${MAX_AVISOS}`, inline: true },
          { name: '💤 Estado', value: inactive ? 'Inactivo' : 'Activo', inline: true },
          { name: '📅 Última asistencia', value: activity.lastEntryDate ? formatDate(activity.lastEntryDate) : 'Nunca', inline: true }
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "racha") {
      const target = message.mentions.members.first() || (args[0] ? await guild.members.fetch(args[0]).catch(() => null) : null);
      if (!target) return message.reply("❌ Menciona a un miembro o pon su ID.");

      const activity = db.getActivity(target.id);

      const embed = new EmbedBuilder()
        .setColor(0xe67e22)
        .setTitle(`🔥 Racha de ${target.displayName}`)
        .setDescription(`**Racha actual:** ${activity.streak} días seguidos\n**Mejor racha:** ${activity.streak} días`)
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    // === COMANDOS DE INACTIVIDAD ===

    if (cmd === "inactividad") {
      const days = parseInt(args[0]);
      if (!days || days < 1) return message.reply(`Uso: ${PREFIX}inactividad <días>\nEjemplo: ${PREFIX}inactividad 5`);

      db.setInactive(message.author.id, days);

      const embed = new EmbedBuilder()
        .setColor(0x9b59b6)
        .setTitle('💤 Inactividad Registrada')
        .setDescription(`**${message.member.displayName}** estará inactivo por **${days} días**.\n\nSe reactivará automáticamente el **${formatDate(new Date(Date.now() + days * 86400000))}**.`)
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "volver") {
      if (!db.isInactive(message.author.id)) return message.reply("❌ No estás marcado como inactivo.");

      db.setActive(message.author.id);

      const embed = new EmbedBuilder()
        .setColor(0x2ecc71)
        .setTitle('✅ Reactivado')
        .setDescription(`**${message.member.displayName}** ha sido reactivado correctamente.`)
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "verinactivos") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const inactive = db.getInactiveMembers();
      if (inactive.length === 0) return message.reply("✅ No hay miembros inactivos actualmente.");

      const embed = new EmbedBuilder()
        .setColor(0x9b59b6)
        .setTitle('💤 Miembros Inactivos')
        .setDescription(
          inactive.map(i => {
            const reason = i.reason ? ` — ${i.reason}` : '';
            return `<@${i.userId}> — ${i.remainingDays} días restantes${reason}`;
          }).join('\n')
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    // === COMANDOS DE AVISOS ===

    if (cmd === "aviso") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const target = message.mentions.members.first();
      if (!target) return message.reply("❌ Menciona a un miembro.");

      const reason = args.slice(1).join(' ');
      if (!reason) return message.reply("❌ Pon un motivo para el aviso.");

      db.addWarning(target.id, reason, message.author.id);
      const warnings = db.getActiveWarnings(target.id);

      const warnEmbed = new EmbedBuilder()
        .setColor(0xe74c3c)
        .setTitle('⚠️ AVISO')
        .setDescription(
          `👤 **Miembro:** <@${target.id}> (${target.id})\n` +
          `📝 **Motivo:** ${reason}\n` +
          `⚖️ **Dado por:** <@${message.author.id}>\n` +
          `📌 **Avisos totales:** ${warnings.length}`
        )
        .setTimestamp();

      const canalAvisos = guild.channels.cache.get(AVISOS_CHANNEL);
      if (canalAvisos) {
        await canalAvisos.send({ embeds: [warnEmbed] });
      }

      await message.reply(`✅ Aviso dado a ${target.displayName}. Total: ${warnings.length} avisos.`);
      db.addAuditLog('Aviso dado', `Aviso a ${target.displayName}: ${reason}`, message.author.id, message.author.tag);
      return;
    }

    if (cmd === "veravisos") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const target = message.mentions.members.first() || (args[0] ? await guild.members.fetch(args[0]).catch(() => null) : null);
      if (!target) return message.reply("❌ Menciona a un miembro o pon su ID.");

      const warnings = db.getWarnings(target.id);
      if (warnings.length === 0) return message.reply(`✅ ${target.displayName} no tiene avisos.`);

      const embed = new EmbedBuilder()
        .setColor(warnings.some(w => w.active) ? 0xe74c3c : 0x2ecc71)
        .setTitle(`⚠️ Avisos de ${target.displayName}`)
        .setDescription(
          warnings.map((w, i) => {
            const status = w.active ? '🔴 Activo' : '✅ Resuelto';
            return `**${i + 1}.** ${status}\n📅 ${formatDateTime(w.date)}\n📝 ${w.reason}\n⚖️ Por: <@${w.givenBy}>`;
          }).join('\n\n')
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "quitaraviso") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const target = message.mentions.members.first() || (args[0] ? await guild.members.fetch(args[0]).catch(() => null) : null);
      if (!target) return message.reply("❌ Menciona a un miembro o pon su ID.");

      const removed = db.removeLastWarning(target.id);
      if (!removed) return message.reply(`❌ ${target.displayName} no tiene avisos activos.`);

      await message.reply(`✅ Último aviso de ${target.displayName} eliminado.`);
      db.addAuditLog('Aviso eliminado', `Aviso eliminado de ${target.displayName}`, message.author.id, message.author.tag);
      return;
    }

    if (cmd === "avisos") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const allWarnings = db.getAllActiveWarnings();
      if (allWarnings.length === 0) return message.reply("✅ No hay avisos activos.");

      const embed = new EmbedBuilder()
        .setColor(0xe74c3c)
        .setTitle('⚠️ Todos los Avisos Activos')
        .setDescription(
          allWarnings.map(w => {
            return `**<@${w.userId}>** — ${w.count} aviso(s)\n${w.warnings.map(aw => `  📝 ${aw.reason}`).join('\n')}`;
          }).join('\n\n')
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    // === COMANDOS DE ASCENSOS ===

    if (cmd === "aprobar") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const pending = db.getPendingPromotions();
      if (pending.length === 0) return message.reply("❌ No hay propuestas pendientes.");

      const index = parseInt(args[0]) - 1;
      if (isNaN(index) || index < 0 || index >= pending.length) {
        return message.reply(`❌ Uso: ${PREFIX}aprobar <número>\nPropuestas: ${pending.map((p, i) => `${i + 1}`).join(', ')}`);
      }

      const promotion = pending[index];
      const member = await guild.members.fetch(promotion.userId).catch(() => null);
      if (!member) return message.reply("❌ Miembro no encontrado.");

      try {
        const oldRank = db.getHighestRank(member);
        if (oldRank) {
          await member.roles.remove(oldRank.id);
        }
        await member.roles.add(promotion.newRoleId);

        const newRank = RANKS.find(r => r.id === promotion.newRoleId);

        const aforo = db.getAforo(member.id);
        if (aforo) {
          const oldChannel = guild.channels.cache.get(aforo.channelId);
          if (oldChannel) {
            try {
              await oldChannel.setName(`${newRank.emoji}┊${member.displayName}`);
            } catch {}
          }
          db.setAforo(member.id, aforo.channelId, newRank.emoji, newRank.name);
        }

        db.removePendingPromotion(index);

        const ascensoEmbed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle('🎉 ASCENSO APROBADO')
          .setDescription(
            `**${member.displayName}** ha sido ascendido\n\n` +
            `${oldRank ? `${oldRank.emoji} ${oldRank.name}` : 'Sin rango'} → ${newRank.emoji} ${newRank.name}\n\n` +
            `✅ Aprobado por: <@${message.author.id}>`
          )
          .setTimestamp();

        const ascensoCanal = guild.channels.cache.get(ASCENSOS_CHANNEL);
        if (ascensoCanal) {
          await ascensoCanal.send({ embeds: [ascensoEmbed] });
        }

        await message.reply(`✅ ${member.displayName} ascendido a ${newRank.emoji} ${newRank.name}`);
        db.addAuditLog('Ascenso aprobado', `${member.displayName} ascendido a ${newRank.name}`, message.author.id, message.author.tag);

      } catch (e) {
        console.error('Error en ascenso:', e);
        await message.reply(`❌ Error al procesar ascenso: ${e.message}`);
      }
      return;
    }

    if (cmd === "rechazar") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const pending = db.getPendingPromotions();
      if (pending.length === 0) return message.reply("❌ No hay propuestas pendientes.");

      const index = parseInt(args[0]) - 1;
      if (isNaN(index) || index < 0 || index >= pending.length) {
        return message.reply(`❌ Uso: ${PREFIX}rechazar <número>\nPropuestas: ${pending.map((p, i) => `${i + 1}`).join(', ')}`);
      }

      const promotion = pending[index];
      db.removePendingPromotion(index);

      await message.reply(`❌ Propuesta para <@${promotion.userId}> rechazada.`);
      db.addAuditLog('Ascenso rechazado', `Ascenso de ${promotion.userId} rechazado`, message.author.id, message.author.tag);
      return;
    }

    // === COMANDOS DE HISTORIAL ===

    if (cmd === "historial") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const target = message.mentions.members.first() || (args[0] ? await guild.members.fetch(args[0]).catch(() => null) : null);
      if (!target) return message.reply("❌ Menciona a un miembro o pon su ID.");

      const activity = db.getActivity(target.id);
      const warnings = db.getWarnings(target.id);
      const rank = db.getHighestRank(target);

      const embed = new EmbedBuilder()
        .setColor(0x3498db)
        .setTitle(`📜 Historial de ${target.displayName}`)
        .addFields(
          { name: '🎖️ Rango actual', value: rank ? `${rank.emoji} ${rank.name}` : 'Sin rango', inline: true },
          { name: '📊 Score', value: `${activity.totalScore}/100`, inline: true },
          { name: '🔥 Racha', value: `${activity.streak} días`, inline: true },
          { name: '⚠️ Avisos', value: `${warnings.length}`, inline: true },
          { name: '📅 Última asistencia', value: activity.lastEntryDate ? formatDate(activity.lastEntryDate) : 'Nunca', inline: true },
          { name: '📝 Total entradas', value: `${activity.entries.length}`, inline: true }
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "informe") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      const members = await guild.members.fetch();
      const rankedMembers = members.filter(m => !m.user.bot && db.getHighestRank(m));

      let totalScore = 0;
      let activos = 0;
      let conAsistenciaHoy = 0;
      let sinAsistencia = 0;
      let inactivos = 0;
      let conAvisos = 0;

      for (const [, member] of rankedMembers) {
        const activity = db.getActivity(member.id);
        totalScore += activity.totalScore;
        if (activity.totalScore > 0) activos++;
        if (db.getTodayActivity(member.id)) conAsistenciaHoy++;
        else if (!db.isInactive(member.id)) sinAsistencia++;
        if (db.isInactive(member.id)) inactivos++;
        if (db.hasActiveWarnings(member.id)) conAvisos++;
      }

      const avgScore = rankedMembers.size > 0 ? Math.round(totalScore / rankedMembers.size) : 0;

      const embed = new EmbedBuilder()
        .setColor(0x3498db)
        .setTitle('📊 INFORME GENERAL')
        .setDescription(`**Fecha:** ${formatDate(new Date().toISOString())}`)
        .addFields(
          { name: '👥 Total miembros', value: `${rankedMembers.size}`, inline: true },
          { name: '🟢 Activos (con score)', value: `${activos}`, inline: true },
          { name: '📊 Score medio', value: `${avgScore}/100`, inline: true },
          { name: '✅ Con asistencia hoy', value: `${conAsistenciaHoy}`, inline: true },
          { name: '❌ Sin asistencia hoy', value: `${sinAsistencia}`, inline: true },
          { name: '💤 Inactivos', value: `${inactivos}`, inline: true },
          { name: '⚠️ Con avisos', value: `${conAvisos}`, inline: true }
        )
        .setTimestamp();

      await message.reply({ embeds: [embed] });
      return;
    }

    if (cmd === "resetactividad") {
      if (!hasJefatura(message.member)) return message.reply("❌ Solo Jefatura.");

      db.resetWeeklyScores();
      await message.reply("✅ Scores de actividad reiniciados.");
      db.addAuditLog('Scores reiniciados', 'Scores de actividad reiniciados manualmente', message.author.id, message.author.tag);
      return;
    }

  } catch (e) {
    console.error('Error procesando comando:', e);
    try { await message.reply('❌ Error interno del bot.').then(m => setTimeout(() => m.delete().catch(() => {}), 5000)); } catch {}
  }
});

// === CRON JOBS ===

function startCronJobs() {

  // Viernes a las 17:00 — Propuestas de ascenso
  cron.schedule('0 17 * * 5', async () => {
    console.log('[CRON] Generando propuestas de ascenso...');
    await generatePromotionProposals();
  });

  // Cada 6 horas — Alertas de inactividad y asistencia
  cron.schedule('0 */6 * * *', async () => {
    console.log('[CRON] Verificando inactividad y asistencia...');
    await checkInactivityAndAttendance();
  });

  console.log('[CRON] Tareas programadas iniciadas');
}

async function generatePromotionProposals() {
  const guild = client.guilds.cache.first();
  if (!guild) return;

  try {
    const members = await guild.members.fetch();
    const rankedMembers = members.filter(m => !m.user.bot && db.getHighestRank(m));

    const promotions = [];

    for (const [, member] of rankedMembers) {
      const currentRank = db.getHighestRank(member);
      if (!currentRank || currentRank.order === 0) continue;

      const activity = db.getActivity(member.id);
      const hasWarnings = db.hasActiveWarnings(member.id);
      const inactive = db.isInactive(member.id);

      const nextRank = RANKS.find(r => r.order === currentRank.order - 1);

      if (activity.totalScore >= 80 && !hasWarnings && !inactive && nextRank) {
        promotions.push({
          userId: member.id,
          username: member.displayName,
          currentRank: currentRank,
          newRank: nextRank,
          newRoleId: nextRank.id,
          score: activity.totalScore,
          streak: activity.streak
        });
      } else if (activity.totalScore < 30 && currentRank.order < RANKS.length - 1) {
        const prevRank = RANKS.find(r => r.order === currentRank.order + 1);
        if (prevRank) {
          promotions.push({
            userId: member.id,
            username: member.displayName,
            currentRank: currentRank,
            newRank: prevRank,
            newRoleId: prevRank.id,
            score: activity.totalScore,
            streak: activity.streak,
            isDemotion: true
          });
        }
      }
    }

    if (promotions.length === 0) {
      console.log('[CRON] No hay propuestas de ascenso/descenso esta semana.');
      return;
    }

    db.setPendingPromotions(promotions);

    const ascensos = promotions.filter(p => !p.isDemotion);
    const descensos = promotions.filter(p => p.isDemotion);

    let desc = '';
    if (ascensos.length > 0) {
      desc += '🟢 **PARA ASCENSO:**\n\n';
      desc += ascensos.map((p, i) =>
        `**${i + 1}.** ${p.currentRank.emoji} <@${p.userId}>\n` +
        `Score: ${p.score} | Racha: ${p.streak} días\n` +
        `Propuesto: ${p.currentRank.emoji} ${p.currentRank.name} → ${p.newRank.emoji} ${p.newRank.name}\n` +
        `Usa \`${PREFIX}aprobar ${i + 1}\` o \`${PREFIX}rechazar ${i + 1}\``
      ).join('\n\n');
    }

    if (descensos.length > 0) {
      desc += '\n\n🔴 **PARA DESCENSO:**\n\n';
      desc += descensos.map((p, i) =>
        `**${i + 1 + ascensos.length}.** ${p.currentRank.emoji} <@${p.userId}>\n` +
        `Score: ${p.score} | Racha: ${p.streak} días\n` +
        `Propuesto: ${p.currentRank.emoji} ${p.currentRank.name} → ${p.newRank.emoji} ${p.newRank.name}\n` +
        `Usa \`${PREFIX}aprobar ${i + 1 + ascensos.length}\` o \`${PREFIX}rechazar ${i + 1 + ascensos.length}\``
      ).join('\n\n');
    }

    const embed = new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle('📊 PROPUESTAS DE ASCENSO — ' + formatDate(new Date().toISOString()))
      .setDescription(desc)
      .setFooter({ text: 'Usa +aprobar <número> o +rechazar <número>' })
      .setTimestamp();

    const jefaturaChannel = guild.channels.cache.get(JEFATURA_CHANNEL);
    if (jefaturaChannel) {
      await jefaturaChannel.send({ embeds: [embed] });
    }

    console.log(`[CRON] ${promotions.length} propuestas generadas.`);

  } catch (e) {
    console.error('[CRON] Error generando propuestas:', e);
  }
}

async function checkInactivityAndAttendance() {
  const guild = client.guilds.cache.first();
  if (!guild) return;

  try {
    const members = await guild.members.fetch();
    const rankedMembers = members.filter(m => !m.user.bot && db.getHighestRank(m));

    let sinAsistencia = [];
    let inactivosLargo = [];

    for (const [, member] of rankedMembers) {
      if (hasJefatura(member)) continue;

      const todayEntry = db.getTodayActivity(member.id);
      if (!todayEntry && !db.isInactive(member.id)) {
        sinAsistencia.push(member);
      }

      const activity = db.getActivity(member.id);
      if (activity.lastEntryDate) {
        const daysSinceLastEntry = Math.floor((Date.now() - new Date(activity.lastEntryDate).getTime()) / 86400000);
        if (daysSinceLastEntry >= DIAS_ALERTA && !db.isInactive(member.id)) {
          inactivosLargo.push({ member, days: daysSinceLastEntry });
        }
      }
    }

    if (sinAsistencia.length === 0 && inactivosLargo.length === 0) return;

    let desc = '';
    if (sinAsistencia.length > 0) {
      desc += `⚠️ **${sinAsistencia.length} miembros sin asistencia hoy:**\n`;
      desc += sinAsistencia.map(m => `<@${m.id}>`).join(', ');
      desc += '\n\n';
    }

    if (inactivosLargo.length > 0) {
      desc += `🔴 **Miembros inactivos (${DIAS_ALERTA}+ días):**\n`;
      desc += inactivosLargo.map(i => `<@${i.member.id}> — ${i.days} días sin actividad`).join('\n');
    }

    const embed = new EmbedBuilder()
      .setColor(0xe74c3c)
      .setTitle('🔔 ALERTA DE ACTIVIDAD')
      .setDescription(desc)
      .setTimestamp();

    const jefaturaChannel = guild.channels.cache.get(JEFATURA_CHANNEL);
    if (jefaturaChannel) {
      await jefaturaChannel.send({ embeds: [embed] });
    }

  } catch (e) {
    console.error('[CRON] Error verificando actividad:', e);
  }
}

client.login(process.env.TOKEN);
