import mongoose from 'mongoose';

let transactional;

async function supportsTransactions() {
  if (transactional === undefined) {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    transactional = Boolean(hello.setName) || hello.msg === 'isdbgrid';
  }
  return transactional;
}

/**
 * Runs a group of writes as one unit.
 *
 * On a replica set (Atlas included) this is a normal MongoDB transaction. A standalone server has no transactions, so
 * each step registers how to undo itself and a failure runs those steps backwards. In both cases every write that
 * depends on current stock or a balance is a single conditional update, so concurrent requests cannot oversell.
 */
export async function unitOfWork(work) {
  if (await supportsTransactions()) {
    return mongoose.connection.transaction((session) => work({ session, undo: () => {} }));
  }
  const steps = [];
  try {
    return await work({ session: undefined, undo: (step) => steps.push(step) });
  } catch (error) {
    for (const step of steps.reverse()) {
      try {
        await step();
      } catch (undoError) {
        console.error('Undo step failed; check this record by hand:', undoError);
      }
    }
    throw error;
  }
}
