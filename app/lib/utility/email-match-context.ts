import { findClientForParsedEmail } from "@/app/lib/utility/helpers";
import {
  loadAdminClientMatchIndex,
  loadAdminClientsByIds,
  loadAdminClientsForNumberLookups,
  loadAdminMetersForClientIds,
} from "@/app/lib/utility/repository";
import type { UtilityClient, UtilityMeter } from "@/app/lib/utility/types";

export type MatchableInboxMessage = {
  parsed: { clientNumber?: string; addressHint?: string };
  submissionClientId?: string | null;
};

export type EmailMatchContext = {
  clients: UtilityClient[];
  meters: UtilityMeter[];
};

function attachLoadedMeterIds(clients: UtilityClient[], meters: UtilityMeter[]): UtilityClient[] {
  const meterIdsByClientId = new Map<string, string[]>();
  for (const meter of meters) {
    const current = meterIdsByClientId.get(meter.clientId) ?? [];
    current.push(meter.id);
    meterIdsByClientId.set(meter.clientId, current);
  }

  return clients.map((client) => ({
    ...client,
    meterIds: meterIdsByClientId.get(client.id) ?? client.meterIds,
  }));
}

function mergeMatchedClients(
  index: UtilityClient[],
  matchedClients: UtilityClient[],
): UtilityClient[] {
  const matchedById = new Map(matchedClients.map((client) => [client.id, client]));
  return index.map((client) => matchedById.get(client.id) ?? client);
}

/**
 * Klienti un skaitītāji tikai šo ziņu piesaistei.
 * Pilnu adrešu indeksu ielādē tikai tad, ja kādu ziņu nevar piesaistīt pēc numura.
 */
export async function loadMatchContextForMessages(
  messages: MatchableInboxMessage[],
): Promise<EmailMatchContext> {
  if (messages.length === 0) {
    return { clients: [], meters: [] };
  }

  const numberCandidates = await loadAdminClientsForNumberLookups(
    messages.map((message) => message.parsed.clientNumber ?? ""),
  );
  const matchedIds = new Set<string>();
  let needsAddressIndex = false;

  for (const message of messages) {
    if (message.submissionClientId) {
      matchedIds.add(message.submissionClientId);
    }

    const byNumber = message.parsed.clientNumber
      ? findClientForParsedEmail(numberCandidates, { clientNumber: message.parsed.clientNumber })
      : null;
    if (byNumber) {
      matchedIds.add(byNumber.id);
      continue;
    }

    if (message.parsed.addressHint) {
      needsAddressIndex = true;
    }
  }

  let clients: UtilityClient[];
  if (needsAddressIndex) {
    const addressIndex = await loadAdminClientMatchIndex();
    for (const message of messages) {
      const client = findClientForParsedEmail(addressIndex, message.parsed);
      if (client) {
        matchedIds.add(client.id);
      }
    }
    clients = mergeMatchedClients(addressIndex, await loadAdminClientsByIds([...matchedIds]));
  } else {
    const loadedById = new Map(numberCandidates.map((client) => [client.id, client]));
    const missingIds = [...matchedIds].filter((id) => !loadedById.has(id));
    const extraClients = await loadAdminClientsByIds(missingIds);
    clients = [...matchedIds]
      .map((id) => loadedById.get(id) ?? extraClients.find((client) => client.id === id))
      .filter((client): client is UtilityClient => Boolean(client));
  }

  const meters = await loadAdminMetersForClientIds([...matchedIds]);
  return {
    clients: attachLoadedMeterIds(clients, meters),
    meters,
  };
}
