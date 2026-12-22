using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BarcelonaPulse.Api.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class StationHours : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "station_hours",
                columns: table => new
                {
                    station_id = table.Column<long>(type: "bigint", nullable: false),
                    hour = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    operating = table.Column<short>(type: "smallint", nullable: false),
                    empty = table.Column<short>(type: "smallint", nullable: false),
                    few = table.Column<short>(type: "smallint", nullable: false),
                    full = table.Column<short>(type: "smallint", nullable: false),
                    out_of_service = table.Column<short>(type: "smallint", nullable: false),
                    counted = table.Column<short>(type: "smallint", nullable: false),
                    bikes = table.Column<int>(type: "integer", nullable: false),
                    docks = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_station_hours", x => new { x.station_id, x.hour });
                    table.ForeignKey(
                        name: "fk_station_hours_stations_station_id",
                        column: x => x.station_id,
                        principalTable: "stations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "station_hours");
        }
    }
}
